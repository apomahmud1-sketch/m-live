// ─────────────────────────────────────────────────────────────────
// Shared live chat — used in Live Rooms and Party Rooms.
// Messages are REAL rows (mlive_room_messages / mlive_party_messages):
// loaded from Supabase, kept fresh with a Realtime subscription,
// and refreshed every 6s as a backup. Nothing is seeded or faked —
// a room with no messages yet shows an honest empty state.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

export default function RoomChat({ roomId, partyId, dark }) {
  const { profile, showToast } = useApp();
  const [messages, setMessages] = useState([]);
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const listRef = useRef(null);

  const table = roomId ? 'mlive_room_messages' : 'mlive_party_messages';
  const key = roomId ? 'room_id' : 'party_id';
  const id = roomId || partyId;

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq(key, id)
      .order('created_at', { ascending: true })
      .limit(100);
    if (!error && data) {
      setMessages(data);
      setLoading(false);
    } else if (error) {
      setLoading(false);
    }
  }, [table, key, id]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`mlive-chat-${table}-${id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table, filter: `${key}=eq.${id}` },
        (payload) => {
          setMessages((m) =>
            m.some((x) => x.id === payload.new.id)
              ? m
              : [...m, payload.new]
          );
        }
      )
      .subscribe();
    const poll = setInterval(load, 6000);
    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [load, table, id, key]);

  useEffect(() => {
    if (messages.length > 0 && listRef.current) {
      listRef.current.scrollToEnd({ animated: true });
    }
  }, [messages.length]);

  const send = async () => {
    const text = msg.trim();
    if (!text || !profile) return;
    setMsg('');
    const { error } = await supabase.from(table).insert({
      [key]: id,
      user_id: profile.id,
      user_name: profile.display_name || 'M Live User',
      text: text.slice(0, 200),
    });
    if (error) {
      showToast('Message failed to send — please try again.');
      setMsg(text);
    } else {
      load();
    }
  };

  return (
    <View style={styles.wrap}>
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(m) => m.id}
        style={styles.list}
        ListEmptyComponent={
          loading ? (
            <Text style={[styles.empty, dark && styles.emptyDark]}>Loading chat…</Text>
          ) : (
            <Text style={[styles.empty, dark && styles.emptyDark]}>
              No messages yet — say hello!
            </Text>
          )
        }
        renderItem={({ item }) => (
          <Text style={[styles.line, dark && styles.lineDark]}>
            <Text style={styles.user}>{item.user_name}: </Text>
            {item.text}
          </Text>
        )}
      />
      <View style={styles.inputRow}>
        <TextInput
          style={[styles.input, dark && styles.inputDark]}
          placeholder="Say something…"
          placeholderTextColor={dark ? '#9ca3af' : '#9ca3af'}
          value={msg}
          onChangeText={setMsg}
          onSubmitEditing={send}
          maxLength={200}
        />
        <TouchableOpacity style={styles.send} onPress={send}>
          <Text style={styles.sendText}>Send</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { color: COLORS.grey, marginTop: 20, textAlign: 'center' },
  emptyDark: { color: '#9ca3af' },
  input: {
    backgroundColor: '#f3f4f6',
    borderRadius: 20,
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  inputDark: { backgroundColor: '#fff', color: '#111827' },
  inputRow: { flexDirection: 'row', gap: 8, padding: 12 },
  line: { color: '#374151', fontSize: 14, marginTop: 6 },
  lineDark: { color: '#e5e7eb' },
  list: { flex: 1, paddingHorizontal: 14 },
  send: {
    backgroundColor: COLORS.purple,
    borderRadius: 20,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  sendText: { color: '#fff', fontWeight: 'bold' },
  user: { color: '#d97706', fontWeight: 'bold' },
  wrap: { flex: 1 },
});
