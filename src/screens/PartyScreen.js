// ─────────────────────────────────────────────────────────────────
// M Live — Party rooms (REAL data).
// Party rooms come from mlive_parties (status = 'live'). When no
// party is live, the screen says so honestly. Tabs filter: Party =
// all, Follow = parties hosted by people you follow, Nearby =
// parties from your country. The old promo banner carousel is gone —
// its claims (e.g. "1,000,000,000 coins every month") were fake.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

const TABS = ['Party', 'Follow', 'Nearby'];

export default function PartyScreen({ navigation }) {
  const [tab, setTab] = useState('Party');
  const [lang, setLang] = useState('All');
  const [loc, setLoc] = useState('All');
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { following, profile } = useApp();

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('mlive_parties')
      .select('*, host:mlive_profiles!mlive_parties_host_id_fkey(*)')
      .eq('status', 'live')
      .order('started_at', { ascending: false });
    if (!error && data) setParties(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', load);
    return unsub;
  }, [navigation, load]);

  const countries = useMemo(() => {
    const set = new Set();
    parties.forEach((p) => {
      if (p.host && p.host.country) set.add(p.host.country);
    });
    return ['All', ...Array.from(set)];
  }, [parties]);

  const languages = useMemo(() => {
    const set = new Set();
    parties.forEach((p) => {
      if (p.host && p.host.language) set.add(p.host.language);
    });
    return ['All', ...Array.from(set)];
  }, [parties]);

  const cycle = (list, current) => {
    const i = list.indexOf(current);
    return list[(i + 1) % list.length];
  };

  const visible = parties.filter((p) => {
    const h = p.host || {};
    if (tab === 'Follow' && !following.includes(p.host_id)) return false;
    if (tab === 'Nearby' && profile && profile.country && h.country !== profile.country)
      return false;
    if (lang !== 'All' && h.language !== lang) return false;
    if (loc !== 'All' && h.country !== loc) return false;
    return true;
  });

  const renderParty = ({ item }) => {
    const h = item.host || {};
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => navigation.navigate('PartyRoom', { party: item, host: h })}
      >
        <LinearGradient
          colors={[h.avatar_color || '#7c3aed', '#7c3aed']}
          style={styles.photo}
        >
          <Text style={styles.avatar}>
            {(item.name || 'P')[0].toUpperCase()}
          </Text>
          <View style={styles.memberChip}>
            <Text style={styles.memberText}>👥 {item.member_count || 0}</Text>
          </View>
        </LinearGradient>
        <Text style={styles.name} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {h.country ? `${h.country} · ` : ''}
          <Text style={styles.lv}>Lv{h.level || 1}</Text>
          {h.language ? ` · ${h.language}` : ''}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <LinearGradient
      colors={[COLORS.goldTop, COLORS.goldMid, COLORS.goldBottom]}
      style={styles.bg}
    >
      <View style={styles.tabs}>
        {TABS.map((t) => (
          <TouchableOpacity key={t} onPress={() => setTab(t)}>
            <Text style={[styles.tab, tab === t && styles.tabActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.filters}>
        <TouchableOpacity
          style={styles.pill}
          onPress={() => setLang(cycle(languages, lang))}
        >
          <Text>🌐 {lang} ⌄</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.pill}
          onPress={() => setLoc(cycle(countries, loc))}
        >
          <Text>📍 {loc} ⌄</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.purple} />
          <Text style={styles.loadingText}>Loading party rooms…</Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperStyle={styles.row}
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
          renderItem={renderParty}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyTitle}>No party rooms are live</Text>
              <Text style={styles.emptyText}>
                When an approved host opens a party room, it will appear
                here. Pull down to refresh.
              </Text>
            </View>
          }
        />
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  avatar: { color: '#fff', fontSize: 56, fontWeight: 'bold' },
  bg: { flex: 1, paddingTop: 48 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    marginBottom: 12,
    padding: 8,
    width: '48%',
  },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  emptyText: { color: COLORS.grey, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: 'bold', marginBottom: 6, textAlign: 'center' },
  emptyWrap: { alignItems: 'center', marginTop: 60, paddingHorizontal: 32 },
  filters: { flexDirection: 'row', paddingHorizontal: 16 },
  list: { padding: 16 },
  loadingText: { color: COLORS.grey, marginTop: 10 },
  lv: { color: COLORS.purple, fontWeight: 'bold' },
  memberChip: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 3,
    position: 'absolute',
    right: 8,
    top: 8,
  },
  memberText: { color: '#fff', fontSize: 11, fontWeight: 'bold' },
  meta: { color: COLORS.grey, fontSize: 12, marginTop: 2 },
  name: { fontSize: 15, fontWeight: 'bold', marginTop: 6 },
  photo: {
    alignItems: 'center',
    borderRadius: 10,
    height: 200,
    justifyContent: 'center',
  },
  pill: {
    backgroundColor: '#fff',
    borderRadius: 20,
    marginRight: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  tab: { color: COLORS.grey, fontSize: 17, marginRight: 22 },
  tabActive: { color: COLORS.purple, fontWeight: 'bold' },
  tabs: { alignItems: 'center', flexDirection: 'row', paddingHorizontal: 16 },
});
