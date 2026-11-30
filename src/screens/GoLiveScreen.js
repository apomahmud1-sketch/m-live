// ─────────────────────────────────────────────────────────────────
// M Live — Go Live (REAL).
// Only reachable by approved hosts (the + button routes viewers to
// HostApply instead). "Start live" creates a REAL mlive_rooms row
// (status = live) and opens it as the broadcaster. The cover is a
// simple emoji picked by the host — cosmetic only.
// ─────────────────────────────────────────────────────────────────
import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

const COVERS = ['🌸', '🌃', '🎤', '🌺'];

export default function GoLiveScreen({ navigation }) {
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState('audio'); // 'audio' | 'multi'
  const [seats, setSeats] = useState(4);
  const [cover, setCover] = useState(0);
  const [busy, setBusy] = useState(false);
  const { profile, showToast } = useApp();

  const startLive = async () => {
    if (!title.trim()) {
      showToast('Please write a live title first.');
      return;
    }
    if (!profile) {
      showToast('Please sign in first.');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase
      .from('mlive_rooms')
      .insert({
        host_id: profile.id,
        title: title.trim().slice(0, 15),
        cover_emoji: COVERS[cover],
        mode,
        seats,
        agora_channel: null,
        status: 'live',
      })
      .select('*, host:mlive_profiles!mlive_rooms_host_id_fkey(*)')
      .single();
    setBusy(false);
    if (error || !data) {
      showToast('Could not start the live — please try again.');
      return;
    }
    // Update the channel name now that we have the room id.
    await supabase
      .from('mlive_rooms')
      .update({ agora_channel: `mlive-room-${data.id}` })
      .eq('id', data.id);
    navigation.replace('LiveRoom', {
      room: { ...data, agora_channel: `mlive-room-${data.id}` },
      host: profile,
      isHost: true,
    });
  };

  return (
    <LinearGradient colors={['#7c3aed', '#5b21b6', '#312e81']} style={styles.bg}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.topBtn}>✕</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Live</Text>
        <Text style={styles.topBtn}> </Text>
      </View>

      <TouchableOpacity
        style={styles.cover}
        onPress={() => setCover((cover + 1) % COVERS.length)}
      >
        <Text style={styles.coverEmoji}>{COVERS[cover]}</Text>
        <Text style={styles.changeCover}>change cover</Text>
      </TouchableOpacity>

      <Text style={styles.label}>Live title</Text>
      <TextInput
        style={styles.input}
        placeholder="Write a live title"
        placeholderTextColor="#c4b5fd"
        value={title}
        onChangeText={(t) => setTitle(t.slice(0, 15))}
        maxLength={15}
      />
      <Text style={styles.counter}>{title.length}/15</Text>

      {mode === 'multi' && (
        <View style={styles.multi}>
          <Text style={styles.multiText}>
            Multi-guest live — up to {seats} seats. Guests join from the
            party seats, and you can mute them.
          </Text>
          <Text style={styles.label}>Seats</Text>
          <View style={styles.row}>
            {[4, 6, 9].map((n) => (
              <TouchableOpacity
                key={n}
                style={[styles.seatBtn, seats === n && styles.seatBtnOn]}
                onPress={() => setSeats(n)}
              >
                <Text style={seats === n ? styles.seatTextOn : styles.seatText}>
                  {n} seats
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {mode === 'audio' && (
        <View style={styles.themeCard}>
          <Text style={styles.themeText}>🎵 Room theme — Golden Night ✓</Text>
          <Text style={styles.eq}>▂▄▆█ ▂▄▆█ ▂▄▆█</Text>
        </View>
      )}

      <TouchableOpacity onPress={startLive} disabled={busy}>
        <LinearGradient
          colors={['#ec4899', '#3b82f6']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.startBtn}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.startText}>Start live</Text>
          )}
        </LinearGradient>
      </TouchableOpacity>
      <Text style={styles.agree}>
        Going live means you agree to the M Live host agreement.
      </Text>

      <View style={styles.modeTabs}>
        <TouchableOpacity
          style={[styles.modeTab, mode === 'audio' && styles.modeTabOn]}
          onPress={() => setMode('audio')}
        >
          <Text style={mode === 'audio' ? styles.modeTextOn : styles.modeText}>
            🎙️ Audio Live
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modeTab, mode === 'multi' && styles.modeTabOn]}
          onPress={() => setMode('multi')}
        >
          <Text style={mode === 'multi' ? styles.modeTextOn : styles.modeText}>
            👥 Multi-guest Live
          </Text>
        </TouchableOpacity>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  agree: { color: '#c4b5fd', fontSize: 12, marginTop: 10, textAlign: 'center' },
  bg: { flex: 1, padding: 20, paddingTop: 48 },
  changeCover: { color: '#fff', fontSize: 12, marginTop: 4, textDecorationLine: 'underline' },
  counter: { color: '#c4b5fd', textAlign: 'right' },
  cover: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 60,
    height: 120,
    justifyContent: 'center',
    marginTop: 20,
    width: 120,
  },
  coverEmoji: { fontSize: 48 },
  eq: { color: '#fbbf24', fontSize: 18, marginTop: 6 },
  input: {
    borderBottomColor: 'rgba(255,255,255,0.5)',
    borderBottomWidth: 1,
    color: '#fff',
    fontSize: 17,
    paddingVertical: 8,
  },
  label: { color: '#fff', fontSize: 15, fontWeight: 'bold', marginTop: 24 },
  modeTab: { borderRadius: 20, paddingHorizontal: 18, paddingVertical: 10 },
  modeTabOn: { backgroundColor: 'rgba(255,255,255,0.25)' },
  modeTabs: { flexDirection: 'row', justifyContent: 'center', marginTop: 'auto' },
  modeText: { color: '#c4b5fd', fontWeight: 'bold' },
  modeTextOn: { color: '#fff', fontWeight: 'bold' },
  multi: { marginTop: 16 },
  multiText: { color: '#fff', lineHeight: 20 },
  row: { flexDirection: 'row', marginTop: 12 },
  seatBtn: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 16,
    marginRight: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  seatBtnOn: { backgroundColor: '#fff' },
  seatText: { color: '#fff', fontWeight: 'bold' },
  seatTextOn: { color: COLORS.purple, fontWeight: 'bold' },
  startBtn: { alignItems: 'center', borderRadius: 30, marginTop: 24, paddingVertical: 15 },
  startText: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  themeCard: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderRadius: 12,
    marginTop: 16,
    padding: 14,
  },
  themeText: { color: '#fff', fontWeight: 'bold' },
  title: { color: '#fff', fontSize: 22, fontWeight: 'bold' },
  topBar: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  topBtn: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
});
