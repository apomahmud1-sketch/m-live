// ─────────────────────────────────────────────────────────────────
// M Live — Home (REAL data).
// Live rooms come from mlive_rooms (status = 'live') joined to
// mlive_profiles. When nobody is live, the screen says so honestly —
// no fake hosts. Stream = all live rooms, Follow = rooms of hosts
// you follow, Nearby = hosts from your country. Country chips filter
// the grid. Suggested Follows shows approved hosts you do not
// follow yet. Check-in and 1-to-1 Match live here too.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

const TABS = ['Stream', 'Follow', 'Nearby'];

export default function HomeScreen({ navigation }) {
  const [tab, setTab] = useState('Stream');
  const [lang, setLang] = useState('All');
  const [loc, setLoc] = useState('All');
  const [rooms, setRooms] = useState([]);
  const [suggested, setSuggested] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { coins, following, profile, toggleFollow } = useApp();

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

  const loadSuggested = useCallback(async () => {
    if (!profile) return;
    const { data } = await supabase
      .from('mlive_profiles')
      .select('id, display_name, avatar_color, level, country')
      .eq('host_status', 'approved')
      .neq('id', profile.id)
      .order('level', { ascending: false })
      .limit(10);
    if (data) {
      setSuggested(data.filter((h) => !following.includes(h.id)));
    }
  }, [profile, following]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadSuggested();
  }, [loadSuggested]);

  // Refresh when the screen is focused again (e.g. after going live).
  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      load();
      loadSuggested();
    });
    return unsub;
  }, [navigation, load, loadSuggested]);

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
    if (tab === 'Follow' && !following.includes(r.host_id)) return false;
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

  const renderSuggested = ({ item }) => (
    <View style={styles.suggestCard}>
      <View
        style={[
          styles.suggestAvatar,
          { backgroundColor: item.avatar_color || COLORS.purple },
        ]}
      >
        <Text style={styles.suggestAvatarText}>
          {(item.display_name || 'M')[0].toUpperCase()}
        </Text>
      </View>
      <Text style={styles.suggestName} numberOfLines={1}>
        {item.display_name}
      </Text>
      <Text style={styles.suggestMeta}>Lv{item.level || 1}</Text>
      <TouchableOpacity
        style={styles.suggestFollow}
        onPress={() => toggleFollow(item.id)}
      >
        <Text style={styles.suggestFollowText}>+ Follow</Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <LinearGradient
      colors={[COLORS.goldTop, COLORS.goldMid, COLORS.goldBottom]}
      style={styles.bg}
    >
      <View style={styles.header}>
        <Text style={styles.logo}>M Live</Text>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.checkinPill}
            onPress={() => navigation.navigate('CheckIn')}
          >
            <Text style={styles.checkinText}>🎁 Check-in</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.coinPill}
            onPress={() => navigation.navigate('WalletTab')}
          >
            <Text style={styles.coinText}>🪙 {coins.toLocaleString()}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <TouchableOpacity key={t} onPress={() => setTab(t)}>
            <Text style={[styles.tab, tab === t && styles.tabActive]}>{t}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipScroll}
        contentContainerStyle={styles.chipRow}
      >
        {countries.map((c) => (
          <TouchableOpacity
            key={c}
            style={[styles.chipBtn, loc === c && styles.chipBtnOn]}
            onPress={() => setLoc(c)}
          >
            <Text style={[styles.chipBtnText, loc === c && styles.chipBtnTextOn]}>
              {c === 'All' ? '🌍 All' : `📍 ${c}`}
            </Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={styles.pill}
          onPress={() => setLang(cycle(languages, lang))}
        >
          <Text>🌐 {lang} ⌄</Text>
        </TouchableOpacity>
      </ScrollView>

      <TouchableOpacity
        style={styles.matchBanner}
        onPress={() => navigation.navigate('Match')}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.matchTitle}>🎲 1-to-1 Video Match</Text>
          <Text style={styles.matchSub}>
            Meet someone new on a private video call — first 30s free.
          </Text>
        </View>
        <Text style={styles.matchGo}>Start ›</Text>
      </TouchableOpacity>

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
                loadSuggested();
              }}
            />
          }
          ListHeaderComponent={
            suggested.length > 0 ? (
              <View style={styles.suggestWrap}>
                <Text style={styles.suggestTitle}>Suggested Follows</Text>
                <FlatList
                  data={suggested}
                  keyExtractor={(h) => h.id}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  renderItem={renderSuggested}
                />
              </View>
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyTitle}>No hosts are live right now</Text>
              <Text style={styles.emptyText}>
                {tab === 'Follow'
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
  checkinPill: {
    backgroundColor: '#fff',
    borderRadius: 20,
    marginRight: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  checkinText: { fontWeight: 'bold' },
  chip: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 8,
    color: '#fff',
    fontSize: 10,
    marginRight: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  chipBtn: {
    backgroundColor: '#fff',
    borderRadius: 20,
    marginRight: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipBtnOn: { backgroundColor: COLORS.purple },
  chipBtnText: { fontWeight: 'bold' },
  chipBtnTextOn: { color: '#fff' },
  chipRow: { alignItems: 'center', paddingHorizontal: 16 },
  chipScroll: { flexGrow: 0, marginTop: 10 },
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
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  headerRight: { flexDirection: 'row' },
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
  matchBanner: {
    alignItems: 'center',
    backgroundColor: COLORS.purple,
    borderRadius: 14,
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
  },
  matchGo: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  matchSub: { color: '#e9d5ff', fontSize: 12, marginTop: 3 },
  matchTitle: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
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
  suggestAvatar: {
    alignItems: 'center',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  suggestAvatarText: { color: '#fff', fontSize: 22, fontWeight: 'bold' },
  suggestCard: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 12,
    marginRight: 10,
    padding: 10,
    width: 104,
  },
  suggestFollow: {
    backgroundColor: COLORS.pink,
    borderRadius: 14,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  suggestFollowText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },
  suggestMeta: { color: COLORS.grey, fontSize: 11, marginTop: 2 },
  suggestName: { fontSize: 13, fontWeight: 'bold', marginTop: 6 },
  suggestTitle: { fontSize: 16, fontWeight: 'bold', marginBottom: 10 },
  suggestWrap: { marginBottom: 16 },
  tab: { color: COLORS.grey, fontSize: 17, marginRight: 22 },
  tabActive: { color: COLORS.purple, fontWeight: 'bold' },
  tabs: { alignItems: 'center', flexDirection: 'row', marginTop: 14, paddingHorizontal: 16 },
  viewers: { color: COLORS.grey, fontSize: 11, marginTop: 2 },
});
