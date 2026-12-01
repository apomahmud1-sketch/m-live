// ─────────────────────────────────────────────────────────────────
// M Live — Match (1-to-1 video calls, REAL).
// - Start Match: the server picks a random available approved host.
// - Or call a specific available host from the list.
// - Per-minute pricing: the host's chat price (capped by level).
//   First 30s are free; a free match (3 per day) gives 120s free.
// - The caller waits for the host to accept (60s timeout).
// - Match History shows past calls.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, FREE_MATCHES_PER_DAY } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

export default function MatchScreen({ navigation }) {
  const { profile, coins, hostStatus, updateProfile, refreshProfile, showToast } =
    useApp();
  const [hosts, setHosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [matching, setMatching] = useState(false);
  const [waitingCall, setWaitingCall] = useState(null);
  const [toggling, setToggling] = useState(false);
  const pollRef = useRef(null);
  const waitStartRef = useRef(0);

  const loadHosts = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from('mlive_profiles')
      .select('id, display_name, avatar_color, level, country, chat_price_per_min')
      .eq('host_status', 'approved')
      .eq('match_available', true)
      .neq('id', profile.id)
      .order('level', { ascending: false })
      .limit(20);
    setHosts(data || []);
    setLoading(false);
  }, [profile]);

  useEffect(() => {
    loadHosts();
  }, [loadHosts]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', loadHosts);
    return unsub;
  }, [navigation, loadHosts]);

  useEffect(
    () => () => {
      if (pollRef.current) clearInterval(pollRef.current);
    },
    []
  );

  // Effective free matches left today (server resets them daily).
  const today = new Date().toISOString().slice(0, 10);
  const freeLeft =
    profile && profile.free_matches_reset && profile.free_matches_reset >= today
      ? profile.free_matches_left || 0
      : FREE_MATCHES_PER_DAY;

  const stopWaiting = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setWaitingCall(null);
    setMatching(false);
  }, []);

  const waitForAnswer = useCallback(
    (call) => {
      setWaitingCall(call);
      waitStartRef.current = Date.now();
      pollRef.current = setInterval(async () => {
        const { data } = await supabase
          .from('mlive_match_calls')
          .select('id, status, channel, price_per_min, free_match, grace_seconds, host_id')
          .eq('id', call.call_id)
          .maybeSingle();
        if (!data) return;
        if (data.status === 'active') {
          stopWaiting();
          const host = hosts.find((h) => h.id === data.host_id) || {
            id: data.host_id,
            display_name: call.host_name || 'Host',
          };
          navigation.navigate('MatchCall', {
            call: {
              call_id: data.id,
              channel: data.channel,
              price_per_min: data.price_per_min,
              free_match: data.free_match,
              grace_seconds: data.grace_seconds,
            },
            role: 'caller',
            peer: host,
          });
        } else if (data.status === 'declined') {
          stopWaiting();
          showToast('The host declined the call.');
        } else if (Date.now() - waitStartRef.current > 60000) {
          supabase.rpc('mlive_end_match_call', {
            p_call_id: call.call_id,
            p_reason: 'no_answer',
          });
          stopWaiting();
          showToast('No answer — the host did not pick up.');
        }
      }, 2000);
    },
    [hosts, navigation, showToast, stopWaiting]
  );

  const startRandomMatch = async () => {
    if (matching) return;
    setMatching(true);
    const { data, error } = await supabase.rpc('mlive_request_match');
    if (error) {
      setMatching(false);
      const msg = String(error.message || '');
      if (msg.includes('no-hosts-available')) {
        showToast('No hosts are available for matching right now.');
      } else if (msg.includes('insufficient-coins')) {
        showToast('Not enough coins — please recharge first.');
      } else {
        showToast('Could not start a match — please try again.');
      }
      return;
    }
    refreshProfile();
    waitForAnswer(data);
  };

  const callHost = async (host) => {
    if (matching) return;
    setMatching(true);
    const { data, error } = await supabase.rpc('mlive_start_match_call', {
      p_host_id: host.id,
    });
    if (error) {
      setMatching(false);
      const msg = String(error.message || '');
      if (msg.includes('host-unavailable')) {
        showToast('This host is not available right now.');
        loadHosts();
      } else if (msg.includes('insufficient-coins')) {
        showToast('Not enough coins — please recharge first.');
      } else {
        showToast('Could not start the call — please try again.');
      }
      return;
    }
    refreshProfile();
    waitForAnswer(data);
  };

  const cancelWaiting = async () => {
    if (waitingCall) {
      await supabase.rpc('mlive_end_match_call', {
        p_call_id: waitingCall.call_id,
        p_reason: 'cancelled',
      });
    }
    stopWaiting();
  };

  const toggleAvailable = async (value) => {
    if (hostStatus !== 'approved' || toggling) return;
    setToggling(true);
    const ok = await updateProfile({ match_available: value });
    setToggling(false);
    if (ok) showToast(value ? 'You are now available for 1-to-1 matches.' : 'Matching turned off.');
  };

  if (matching && waitingCall) {
    return (
      <View style={styles.bg}>
        <Text style={styles.waitTitle}>Calling {waitingCall.host_name || 'host'}…</Text>
        <ActivityIndicator size="large" color={COLORS.purple} style={{ marginTop: 24 }} />
        <Text style={styles.waitText}>
          Waiting for the host to accept. The first{' '}
          {waitingCall.free_match ? '2 minutes are free' : '30 seconds are free'}.
        </Text>
        <Text style={styles.waitPrice}>
          {waitingCall.price_per_min.toLocaleString()} coins / min after that
        </Text>
        <TouchableOpacity style={styles.cancelBtn} onPress={cancelWaiting}>
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <ScrollView style={styles.bg} contentContainerStyle={styles.wrap}>
      <Text style={styles.title}>1-to-1 Video Match</Text>
      <Text style={styles.sub}>
        Meet someone new on a private video call. Per-minute pricing — the
        first 30 seconds are free.
      </Text>

      <View style={styles.infoRow}>
        <View style={styles.infoBox}>
          <Text style={styles.infoLabel}>Free matches today</Text>
          <Text style={styles.infoValue}>
            {freeLeft} / {FREE_MATCHES_PER_DAY}
          </Text>
        </View>
        <View style={styles.infoBox}>
          <Text style={styles.infoLabel}>My coins</Text>
          <Text style={styles.infoValue}>🪙 {coins.toLocaleString()}</Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.matchBtn}
        onPress={startRandomMatch}
        disabled={matching}
      >
        {matching ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.matchBtnText}>🎲 Start Match</Text>
        )}
      </TouchableOpacity>
      <Text style={styles.hint}>
        A random available host is picked for you. A free match gives you 2
        free minutes.
      </Text>

      {hostStatus === 'approved' ? (
        <View style={styles.toggleRow}>
          <Text style={styles.toggleLabel}>Available for 1-to-1 matches</Text>
          <Switch
            value={Boolean(profile && profile.match_available)}
            onValueChange={toggleAvailable}
            disabled={toggling}
          />
        </View>
      ) : null}

      <TouchableOpacity
        style={styles.historyLink}
        onPress={() => navigation.navigate('MatchHistory')}
      >
        <Text style={styles.historyText}>📞 Match History ›</Text>
      </TouchableOpacity>

      <Text style={styles.section}>Available hosts</Text>
      {loading ? (
        <ActivityIndicator color={COLORS.purple} style={{ marginTop: 16 }} />
      ) : hosts.length === 0 ? (
        <Text style={styles.empty}>
          No hosts are available for matching right now. Try again later.
        </Text>
      ) : (
        hosts.map((h) => (
          <View key={h.id} style={styles.hostRow}>
            <View style={[styles.avatar, { backgroundColor: h.avatar_color || COLORS.purple }]}>
              <Text style={styles.avatarText}>
                {(h.display_name || 'M')[0].toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.hostName}>{h.display_name}</Text>
              <Text style={styles.hostMeta}>
                Lv{h.level || 1}
                {h.country ? ` · ${h.country}` : ''} ·{' '}
                {(h.chat_price_per_min ?? 0).toLocaleString()} coins/min
              </Text>
            </View>
            <TouchableOpacity style={styles.callBtn} onPress={() => callHost(h)}>
              <Text style={styles.callBtnText}>📹 Call</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  avatar: {
    alignItems: 'center',
    borderRadius: 24,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  avatarText: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
  bg: { backgroundColor: COLORS.lavender, flex: 1 },
  callBtn: {
    backgroundColor: COLORS.pink,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  callBtnText: { color: '#fff', fontWeight: 'bold' },
  cancelBtn: {
    backgroundColor: '#ef4444',
    borderRadius: 24,
    marginTop: 28,
    paddingHorizontal: 28,
    paddingVertical: 12,
  },
  cancelText: { color: '#fff', fontWeight: 'bold' },
  empty: { color: COLORS.grey, marginTop: 12, textAlign: 'center' },
  hint: { color: COLORS.grey, fontSize: 12, marginTop: 8, textAlign: 'center' },
  historyLink: { alignItems: 'center', marginTop: 18 },
  historyText: { color: COLORS.purple, fontWeight: 'bold' },
  hostMeta: { color: COLORS.grey, fontSize: 12, marginTop: 3 },
  hostName: { fontSize: 16, fontWeight: 'bold' },
  hostRow: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    flexDirection: 'row',
    marginTop: 10,
    padding: 12,
  },
  infoBox: {
    backgroundColor: '#fff',
    borderRadius: 12,
    flex: 1,
    padding: 12,
  },
  infoLabel: { color: COLORS.grey, fontSize: 12 },
  infoRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  infoValue: { fontSize: 17, fontWeight: 'bold', marginTop: 4 },
  matchBtn: {
    alignItems: 'center',
    backgroundColor: COLORS.purple,
    borderRadius: 28,
    marginTop: 20,
    paddingVertical: 16,
  },
  matchBtnText: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  section: { fontSize: 17, fontWeight: 'bold', marginTop: 24 },
  sub: { color: COLORS.grey, fontSize: 13, lineHeight: 19, marginTop: 6 },
  title: { fontSize: 24, fontWeight: 'bold' },
  toggleLabel: { fontWeight: 'bold' },
  toggleRow: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
    padding: 14,
  },
  waitPrice: { color: COLORS.grey, marginTop: 6, textAlign: 'center' },
  waitText: { color: COLORS.grey, marginTop: 16, textAlign: 'center' },
  waitTitle: { fontSize: 20, fontWeight: 'bold', textAlign: 'center' },
  wrap: { padding: 20, paddingTop: 60 },
});
