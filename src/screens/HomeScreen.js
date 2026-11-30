// ─────────────────────────────────────────────────────────────────
// M Live — Home (REAL data).
// Live rooms come from mlive_rooms (status = 'live') joined to
// mlive_profiles. When nobody is live, the screen says so honestly —
// no fake hosts. Tabs actually filter: Discover = all live rooms,
// Friends = rooms of hosts you follow, Nearby = hosts from your
// country. Language / country filters cycle through values that
// actually exist in the list.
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

const TABS = ['Discover', 'Friends', 'Nearby'];

export default function HomeScreen({ navigation }) {
  const [tab, setTab] = useState('Discover');
  const [lang, setLang] = useState('All');
  const [loc, setLoc] = useState('All');
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { coins, following, profile } = useApp();

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('mlive_rooms')
      .select('*, host:mlive_profiles!mlive_rooms_host_id_fkey(*)')
      .eq('status', 'live')
      .order('started_at', { ascending: false });
    if (!error && data) setRooms(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Refresh when the screen is focused again (e.g. after going live).
  useEffect(() => {
    const unsub = navigation.addListener('focus', load);
    return unsub;
  }, [navigation, load]);

  const countries = useMemo(() => {
    const set = new Set();
    rooms.forEach((r) => {
      if (r.host && r.host.country) set.add(r.host.country);
    });
    return ['All', ...Array.from(set)];
  }, [rooms]);

  const languages = useMemo(() => {
    const set = new Set();
    rooms.forEach((r) => {
      if (r.host && r.host.language) set.add(r.host.language);
    });
    return ['All', ...Array.from(set)];
  }, [rooms]);

  const cycle = (list, current) => {
    const i = list.indexOf(current);
    return list[(i + 1) % list.length];
  };

  const visible = rooms.filter((r) => {
    const h = r.host || {};
    if (tab === 'Friends' && !following.includes(r.host_id)) return false;
    if (tab === 'Nearby' && profile && profile.country && h.country !== profile.country)
      return false;
    if (lang !== 'All' && h.language !== lang) return false;
    if (loc !== 'All' && h.country !== loc) return false;
    return true;
  });

  const renderRoom = ({ item }) => {
    const h = item.host || {};
    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => navigation.navigate('LiveRoom', { room: item, host: h })}
      >
        <LinearGradient
          colors={[h.avatar_color || '#7c3aed', '#7c3aed']}
          style={styles.photo}
        >
          <Text style={styles.avatar}>
            {(h.display_name || 'M')[0].toUpperCase()}
          </Text>
          <View style={styles.liveBadge}>
            <Text style={styles.liveText}>● LIVE</Text>
          </View>
          <View style={styles.chips}>
            {h.country ? <Text style={styles.chip}>{h.country}</Text> : null}
            {h.language ? <Text style={styles.chip}>{h.language}</Text> : null}
            <Text style={[styles.chip, styles.lv]}>Lv{h.level || 1}</Text>
          </View>
        </LinearGradient>
        <Text style={styles.name} numberOfLines={1}>
          {h.display_name || 'M Live Host'}
        </Text>
        <Text style={styles.status} numberOfLines={1}>
          {item.title || 'Live'}
        </Text>
        <Text style={styles.viewers}>
          👁 {(item.viewer_count || 0).toLocaleString()} watching
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <LinearGradient
      colors={[COLORS.goldTop, COLORS.goldMid, COLORS.goldBottom]}
      style={styles.bg}
    >
      <View style={styles.header}>
        <Text style={styles.logo}>M Live</Text>
        <TouchableOpacity
          style={styles.coinPill}
          onPress={() => navigation.navigate('WalletTab')}
        >
          <Text style={styles.coinText}>🪙 {coins.toLocaleString()}</Text>
        </TouchableOpacity>
      </View>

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
          <Text style={styles.loadingText}>Loading live rooms…</Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(r) => r.id}
          numColumns={2}
          columnWrapperStyle={styles.row}
          renderItem={renderRoom}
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
              <Text style={styles.emptyTitle}>No hosts are live right now</Text>
              <Text style={styles.emptyText}>
                {tab === 'Friends'
                  ? 'Hosts you follow will appear here when they go live.'
                  : 'When an approved host goes live, their room will appear here. Pull down to refresh.'}
              </Text>
            </View>
          }
        />
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  avatar: { color: '#fff', fontSize: 64, fontWeight: 'bold' },
  bg: { flex: 1, paddingTop: 48 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    marginBottom: 14,
    padding: 8,
    width: '48%',
  },
  center: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  chip: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 8,
    color: '#fff',
    fontSize: 10,
    marginRight: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  chips: { bottom: 8, flexDirection: 'row', left: 8, position: 'absolute' },
  coinPill: {
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  coinText: { fontWeight: 'bold' },
  emptyText: { color: COLORS.grey, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: 'bold', marginBottom: 6, textAlign: 'center' },
  emptyWrap: { alignItems: 'center', marginTop: 60, paddingHorizontal: 32 },
  filters: { flexDirection: 'row', paddingHorizontal: 16 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  list: { padding: 16 },
  liveBadge: {
    backgroundColor: '#ef4444',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    position: 'absolute',
    right: 8,
    top: 8,
  },
  liveText: { color: '#fff', fontSize: 10, fontWeight: 'bold' },
  loadingText: { color: COLORS.grey, marginTop: 10 },
  logo: { color: COLORS.purpleDark, fontSize: 26, fontWeight: 'bold' },
  lv: { backgroundColor: COLORS.purple },
  name: { fontSize: 15, fontWeight: 'bold', marginTop: 6 },
  photo: {
    alignItems: 'center',
    borderRadius: 10,
    height: 232,
    justifyContent: 'center',
  },
  pill: {
    backgroundColor: '#fff',
    borderRadius: 20,
    marginRight: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  row: { justifyContent: 'space-between' },
  status: { color: COLORS.grey, fontSize: 11, marginTop: 2 },
  tab: { color: COLORS.grey, fontSize: 17, marginRight: 22 },
  tabActive: { color: COLORS.purple, fontWeight: 'bold' },
  tabs: { alignItems: 'center', flexDirection: 'row', marginTop: 14, paddingHorizontal: 16 },
  viewers: { color: COLORS.grey, fontSize: 11, marginTop: 2 },
});
