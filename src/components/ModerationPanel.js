// ─────────────────────────────────────────────────────────────────
// M Live — Host moderation panel for live rooms (REAL).
// - Host: kick, mute/unmute, block/unblock, set/remove admin,
//   manage blocked words. Room admins: kick, mute/unmute.
// - All actions go through mlive_room_moderate (server-side auth);
//   the panel only renders what the server allows.
// - Chatters are the real people who have sent chat in this room.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';

export default function ModerationPanel({ visible, roomId, hostId, onClose }) {
  const { profile, showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [mod, setMod] = useState({ muted: [], blocked: [], admins: [], words: [], kicked: [] });
  const [chatters, setChatters] = useState([]);
  const [newWord, setNewWord] = useState('');

  const isHost = profile && profile.id === hostId;
  const isAdmin = mod.admins.some((a) => a.user_id === (profile && profile.id));

  const load = useCallback(async () => {
    if (!roomId) return;
    const [{ data: state }, { data: msgs }] = await Promise.all([
      supabase.rpc('mlive_get_room_mod_state', { p_room_id: roomId }),
      supabase
        .from('mlive_room_messages')
        .select('user_id, user_name')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(100),
    ]);
    if (state) setMod(state);
    if (msgs) {
      const seen = new Map();
      msgs.forEach((m) => {
        if (!seen.has(m.user_id)) seen.set(m.user_id, m.user_name);
      });
      setChatters(
        Array.from(seen.entries()).map(([user_id, user_name]) => ({ user_id, user_name }))
      );
    }
    setLoading(false);
  }, [roomId]);

  useEffect(() => {
    if (visible) {
      setLoading(true);
      load();
    }
  }, [visible, load]);

  const act = async (action, userId, word) => {
    const { error } = await supabase.rpc('mlive_room_moderate', {
      p_room_id: roomId,
      p_action: action,
      p_user_id: userId || null,
      p_word: word || null,
    });
    if (error) {
      showToast('That did not work — please try again.');
      return;
    }
    if (action === 'kick') showToast('User kicked out of the room.');
    if (action === 'block') showToast('User blocked from this room.');
    if (action === 'mute') showToast('User muted.');
    if (action === 'admin') showToast('User is now a room admin.');
    load();
  };

  const addWord = async () => {
    const w = newWord.trim().toLowerCase();
    if (!w) return;
    setNewWord('');
    await act('add_word', null, w);
  };

  const inList = (list, userId) => list.some((x) => x.user_id === userId);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.bg}>
        <View style={styles.header}>
          <Text style={styles.title}>Room Moderation</Text>
          <TouchableOpacity onPress={onClose}>
            <Text style={styles.close}>✕ Close</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={COLORS.purple} style={{ marginTop: 40 }} />
        ) : (
          <ScrollView contentContainerStyle={styles.wrap}>
            <Text style={styles.section}>People in chat</Text>
            {chatters.length === 0 ? (
              <Text style={styles.empty}>Nobody has sent a chat message yet.</Text>
            ) : (
              chatters.map((c) => {
                const muted = inList(mod.muted, c.user_id);
                const blocked = inList(mod.blocked, c.user_id);
                const admin = inList(mod.admins, c.user_id);
                const isSelf = profile && c.user_id === profile.id;
                return (
                  <View key={c.user_id} style={styles.userRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.userName}>{c.user_name}</Text>
                      <Text style={styles.userMeta}>
                        {muted ? 'Muted · ' : ''}
                        {blocked ? 'Blocked · ' : ''}
                        {admin ? 'Admin' : ''}
                      </Text>
                    </View>
                    {isSelf || c.user_id === hostId ? null : (
                      <View style={styles.btnCol}>
                        <TouchableOpacity
                          style={styles.smallBtn}
                          onPress={() => act('kick', c.user_id)}
                        >
                          <Text>Kick</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.smallBtn}
                          onPress={() =>
                            act(muted ? 'unmute' : 'mute', c.user_id)
                          }
                        >
                          <Text>{muted ? 'Unmute' : 'Mute'}</Text>
                        </TouchableOpacity>
                        {isHost ? (
                          <>
                            <TouchableOpacity
                              style={styles.smallBtn}
                              onPress={() =>
                                act(blocked ? 'unblock' : 'block', c.user_id)
                              }
                            >
                              <Text>{blocked ? 'Unblock' : 'Block'}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.smallBtn}
                              onPress={() =>
                                act(admin ? 'unadmin' : 'admin', c.user_id)
                              }
                            >
                              <Text>{admin ? 'Remove admin' : 'Make admin'}</Text>
                            </TouchableOpacity>
                          </>
                        ) : null}
                      </View>
                    )}
                  </View>
                );
              })
            )}

            {isHost ? (
              <>
                <Text style={styles.section}>Blocked words</Text>
                <Text style={styles.hint}>
                  Messages with these words are shown as ***.
                </Text>
                <View style={styles.wordRow}>
                  <TextInput
                    style={styles.wordInput}
                    placeholder="Add a word to block"
                    value={newWord}
                    onChangeText={setNewWord}
                    maxLength={30}
                  />
                  <TouchableOpacity style={styles.addBtn} onPress={addWord}>
                    <Text style={styles.addBtnText}>Add</Text>
                  </TouchableOpacity>
                </View>
                {mod.words.length === 0 ? (
                  <Text style={styles.empty}>No blocked words yet.</Text>
                ) : (
                  mod.words.map((w) => (
                    <View key={w} style={styles.wordChipRow}>
                      <Text style={styles.wordChip}>{w}</Text>
                      <TouchableOpacity onPress={() => act('remove_word', null, w)}>
                        <Text style={styles.removeWord}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}

                {mod.muted.length > 0 ? (
                  <>
                    <Text style={styles.section}>Muted users</Text>
                    {mod.muted.map((m) => (
                      <View key={m.user_id} style={styles.wordChipRow}>
                        <Text style={styles.wordChip}>{m.user_name}</Text>
                        <TouchableOpacity onPress={() => act('unmute', m.user_id)}>
                          <Text style={styles.link}>Unmute</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </>
                ) : null}

                {mod.blocked.length > 0 ? (
                  <>
                    <Text style={styles.section}>Blocked users</Text>
                    {mod.blocked.map((m) => (
                      <View key={m.user_id} style={styles.wordChipRow}>
                        <Text style={styles.wordChip}>{m.user_name}</Text>
                        <TouchableOpacity onPress={() => act('unblock', m.user_id)}>
                          <Text style={styles.link}>Unblock</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </>
                ) : null}
              </>
            ) : null}
            {!isHost && !isAdmin ? (
              <Text style={styles.empty}>
                You are not a moderator of this room.
              </Text>
            ) : null}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  addBtn: {
    backgroundColor: COLORS.purple,
    borderRadius: 18,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  addBtnText: { color: '#fff', fontWeight: 'bold' },
  bg: { backgroundColor: COLORS.lavender, flex: 1, paddingTop: 48 },
  btnCol: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end', maxWidth: '60%' },
  close: { color: COLORS.purple, fontWeight: 'bold' },
  empty: { color: COLORS.grey, marginTop: 8 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  hint: { color: COLORS.grey, fontSize: 12, marginTop: 4 },
  link: { color: COLORS.purple, fontWeight: 'bold' },
  removeWord: { color: COLORS.red, fontWeight: 'bold', paddingHorizontal: 8 },
  section: { fontSize: 17, fontWeight: 'bold', marginTop: 20 },
  smallBtn: {
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  title: { fontSize: 20, fontWeight: 'bold' },
  userMeta: { color: COLORS.grey, fontSize: 12, marginTop: 2 },
  userName: { fontWeight: 'bold' },
  userRow: {
    backgroundColor: '#fff',
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    padding: 12,
  },
  wordChip: { fontWeight: 'bold' },
  wordChipRow: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    padding: 12,
  },
  wordInput: {
    backgroundColor: '#fff',
    borderRadius: 20,
    flex: 1,
    marginRight: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  wordRow: { flexDirection: 'row', marginTop: 10 },
  wrap: { padding: 16 },
});
