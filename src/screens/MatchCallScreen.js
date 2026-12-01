// ─────────────────────────────────────────────────────────────────
// M Live — 1-to-1 Match call (REAL).
// - Video: Agora 1-to-1 (duo mode — remote full-screen, my camera
//   picture-in-picture), channel mlive-match-<call id>.
// - Billing is server-side: the caller settles one minute at a
//   time (mlive_match_tick) once the grace period has passed
//   (30s, or 120s on a free match). If the caller runs out of
//   coins the server ends the call and the screen hangs up.
// - Either side can end the call; a summary is shown.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';
import LiveVideo from '../agora/LiveVideo';

function fmtClock(totalSec) {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function MatchCallScreen({ route, navigation }) {
  const call = (route.params && route.params.call) || {};
  const role = (route.params && route.params.role) || 'caller';
  const peer = (route.params && route.params.peer) || {};
  const { profile, coins, refreshProfile, showToast } = useApp();
  const videoRef = useRef(null);
  const [remoteJoined, setRemoteJoined] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [minutesBilled, setMinutesBilled] = useState(0);
  const [muted, setMuted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [summary, setSummary] = useState(null);
  const endedRef = useRef(false);
  const elapsedRef = useRef(0);
  const nextTickAtRef = useRef((call.grace_seconds || 30) + 60);
  const tickingRef = useRef(false);

  const callId = call.call_id;
  const price = call.price_per_min || 0;
  const isCaller = role === 'caller';

  // Timer runs only while the other person is connected.
  useEffect(() => {
    if (!remoteJoined || ended) return undefined;
    const t = setInterval(() => {
      setElapsed((e) => {
        elapsedRef.current = e + 1;
        return e + 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [remoteJoined, ended]);

  // Caller: settle one minute each time a billing boundary passes.
  useEffect(() => {
    if (!isCaller || !remoteJoined || ended) return undefined;
    if (elapsed < nextTickAtRef.current || tickingRef.current) return undefined;
    tickingRef.current = true;
    nextTickAtRef.current += 60;
    (async () => {
      const { data, error } = await supabase.rpc('mlive_match_tick', {
        p_call_id: callId,
      });
      tickingRef.current = false;
      if (error) return;
      if (data && data.ok) {
        setMinutesBilled(data.minutes_billed || 0);
        refreshProfile();
      } else if (data && data.reason === 'insufficient') {
        showToast('Out of coins — the call is ending.');
        endCall('insufficient');
      } else if (data && data.reason === 'call-not-active') {
        endCall('ended');
      }
    })();
    return undefined;
  }, [elapsed, isCaller, remoteJoined, ended, callId]);

  // Watch the call row: if the other side ends it, hang up too.
  // The host also uses this to see minutes billed (their earnings).
  useEffect(() => {
    if (!callId || ended) return undefined;
    const t = setInterval(async () => {
      const { data } = await supabase
        .from('mlive_match_calls')
        .select('status, minutes_billed, coins_charged, host_earned')
        .eq('id', callId)
        .maybeSingle();
      if (!data) return;
      if (typeof data.minutes_billed === 'number') {
        setMinutesBilled(data.minutes_billed);
      }
      if (data.status !== 'active' && data.status !== 'ringing' && !endedRef.current) {
        endedRef.current = true;
        setEnded(true);
        setSummary({
          durationSec: elapsedRef.current,
          minutesBilled: data.minutes_billed || 0,
          coinsCharged: data.coins_charged || 0,
          hostEarned: data.host_earned || 0,
          byOther: true,
        });
      }
    }, 3000);
    return () => clearInterval(t);
  }, [callId, ended]);

  const endCall = useCallback(
    async (reason) => {
      if (endedRef.current) return;
      endedRef.current = true;
      setEnded(true);
      const { data } = await supabase.rpc('mlive_end_match_call', {
        p_call_id: callId,
        p_reason: reason || 'ended',
      });
      if (videoRef.current) videoRef.current.leave();
      refreshProfile();
      setSummary({
        durationSec: elapsed,
        minutesBilled: (data && data.minutes_billed) || minutesBilled,
        coinsCharged: (data && data.coins_charged) || 0,
        hostEarned: (data && data.host_earned) || 0,
        byOther: false,
      });
    },
    [callId, elapsed, minutesBilled, refreshProfile]
  );

  // If I leave the screen without ending, end the call.
  useEffect(
    () => () => {
      if (!endedRef.current && callId) {
        supabase.rpc('mlive_end_match_call', {
          p_call_id: callId,
          p_reason: 'left',
        });
      }
    },
    [callId]
  );

  if (!callId) {
    return (
      <View style={styles.bg}>
        <Text style={styles.title}>This call is not available.</Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backLink}>← Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (ended && summary) {
    return (
      <View style={styles.bg}>
        <Text style={styles.title}>Call ended</Text>
        <Text style={styles.sumText}>Duration: {fmtClock(summary.durationSec)}</Text>
        <Text style={styles.sumText}>
          Billed minutes: {summary.minutesBilled}
        </Text>
        {isCaller ? (
          <Text style={styles.sumText}>
            Coins spent: {summary.coinsCharged.toLocaleString()}
          </Text>
        ) : (
          <Text style={styles.sumText}>
            You earned: {summary.hostEarned.toLocaleString()} diamonds
          </Text>
        )}
        {summary.byOther ? (
          <Text style={styles.sumText}>The other person ended the call.</Text>
        ) : null}
        <TouchableOpacity
          style={styles.doneBtn}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.doneText}>Done</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const spent = minutesBilled * price;

  return (
    <View style={styles.bg}>
      <View style={styles.topBar}>
        <Text style={styles.peerName} numberOfLines={1}>
          {peer.display_name || 'Match'} · Lv{peer.level || 1}
        </Text>
        <Text style={styles.timer}>{fmtClock(elapsed)}</Text>
      </View>

      <LiveVideo
        ref={videoRef}
        channel={call.channel}
        role="broadcaster"
        duo
        style={styles.video}
        onRemoteChange={(n) => setRemoteJoined(n > 0)}
      />

      <View style={styles.billBox}>
        <Text style={styles.billLine}>
          {price.toLocaleString()} coins / min
          {call.free_match ? ' · free match (first 2 min free)' : ' · first 30s free'}
        </Text>
        <Text style={styles.billLine}>
          {isCaller
            ? `Spent so far: ${spent.toLocaleString()} coins · Balance: ${coins.toLocaleString()}`
            : `Earned so far: ${spent.toLocaleString()} diamonds`}
        </Text>
        {!remoteJoined ? (
          <Text style={styles.waiting}>Waiting for the other person to join…</Text>
        ) : null}
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => {
            const next = !muted;
            setMuted(next);
            if (videoRef.current) videoRef.current.setMuted(next);
          }}
        >
          <Text>{muted ? '🔇 Muted' : '🎙️ Mic on'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={() => {
            if (videoRef.current) videoRef.current.switchCamera();
          }}
        >
          <Text>🔄 Switch camera</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.actionBtn, styles.endBtn]}
          onPress={() => endCall('ended')}
        >
          <Text style={styles.endBtnText}>■ End call</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actionBtn: {
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12 },
  backLink: { color: COLORS.pink, fontWeight: 'bold', marginTop: 16, textAlign: 'center' },
  bg: { backgroundColor: '#111827', flex: 1, paddingTop: 48 },
  billBox: { paddingHorizontal: 16, paddingVertical: 8 },
  billLine: { color: '#d1d5db', fontSize: 13, marginTop: 2 },
  doneBtn: {
    backgroundColor: COLORS.purple,
    borderRadius: 24,
    marginTop: 24,
    paddingHorizontal: 28,
    paddingVertical: 12,
  },
  doneText: { color: '#fff', fontWeight: 'bold' },
  endBtn: { backgroundColor: '#ef4444' },
  endBtnText: { color: '#fff', fontWeight: 'bold' },
  peerName: { color: '#fff', flex: 1, fontWeight: 'bold' },
  sumText: { color: '#9ca3af', marginTop: 8, textAlign: 'center' },
  timer: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  title: { color: '#fff', fontSize: 20, fontWeight: 'bold', textAlign: 'center' },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  video: { flex: 1, margin: 12 },
  waiting: { color: '#fbbf24', fontSize: 13, marginTop: 6 },
});
