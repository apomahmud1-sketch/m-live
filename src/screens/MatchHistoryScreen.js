// ─────────────────────────────────────────────────────────────────
// M Live — Match History (REAL).
// Past 1-to-1 Match calls for me, as caller or host, from
// mlive_match_calls. Shows the other person, date, duration and
// what it cost (caller) or earned (host).
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

function fmtClock(totalSec) {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleString();
  } catch (e) {
    return iso || '';
  }
}

export default function MatchHistoryScreen() {
  const { profile } = useApp();
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from('mlive_match_calls')
      .select(
        '*, caller:mlive_profiles!mlive_match_calls_caller_id_fkey(display_name), host:mlive_profiles!mlive_match_calls_host_id_fkey(display_name)'
      )
      .or(`caller_id.eq.${profile.id},host_id.eq.${profile.id}`)
      .order('created_at', { ascending: false })
      .limit(50);
    if (data) setCalls(data);
    setLoading(false);
    setRefreshing(false);
  }, [profile]);

  useEffect(() => {
    load();
  }, [load]);

  const renderItem = ({ item }) => {
    const iWasCaller = item.caller_id === profile.id;
    const peer = iWasCaller ? item.host : item.caller;
    const secs =
      item.started_at && item.ended_at
        ? Math.max(
            0,
            Math.round(
              (new Date(item.ended_at) - new Date(item.started_at)) / 1000
            )
          )
        : 0;
    return (
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>
            {(peer && peer.display_name) || 'Match'}
            {iWasCaller ? ' (you called)' : ' (called you)'}
          </Text>
          <Text style={styles.meta}>
            {fmtDate(item.created_at)} · {fmtClock(secs)}
          </Text>
          <Text style={styles.meta}>
            {item.status === 'active'
              ? 'Ongoing'
              : item.status === 'declined'
                ? 'Declined'
                : item.status === 'cancelled'
                  ? 'Cancelled'
                  : item.status === 'no_answer'
                    ? 'No answer'
                    : 'Ended'}
            {item.free_match ? ' · free match' : ''}
          </Text>
        </View>
        <Text style={[styles.money, !iWasCaller && styles.earned]}>
          {iWasCaller
            ? `-${(item.coins_charged || 0).toLocaleString()} 🪙`
            : `+${(item.host_earned || 0).toLocaleString()} 💎`}
        </Text>
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.purple} />
      </View>
    );
  }

  return (
    <View style={styles.bg}>
      <Text style={styles.title}>Match History</Text>
      <FlatList
        data={calls}
        keyExtractor={(c) => c.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyTitle}>No matches yet</Text>
            <Text style={styles.emptyText}>
              Your 1-to-1 video calls will appear here.
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { backgroundColor: COLORS.lavender, flex: 1, paddingTop: 60 },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  earned: { color: COLORS.green },
  emptyText: { color: COLORS.grey, fontSize: 13, textAlign: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: 'bold', marginBottom: 6, textAlign: 'center' },
  emptyWrap: { alignItems: 'center', marginTop: 60, paddingHorizontal: 32 },
  list: { padding: 16 },
  meta: { color: COLORS.grey, fontSize: 12, marginTop: 3 },
  money: { color: COLORS.red, fontWeight: 'bold' },
  name: { fontSize: 15, fontWeight: 'bold' },
  row: {
    backgroundColor: '#fff',
    borderRadius: 12,
    flexDirection: 'row',
    marginBottom: 10,
    padding: 14,
  },
  title: { fontSize: 22, fontWeight: 'bold', paddingHorizontal: 16 },
});
