// ─────────────────────────────────────────────────────────────────
// M Live — Live Room (REAL).
// - Video: real Agora join (LiveVideo). Audience sees the host;
//   the host sees their own preview.
// - Chat: real rows in mlive_room_messages (RoomChat).
// - Gifts: real settlement via mlive_send_gift (GiftBar).
// - Viewers: real counter, bumped on join and lowered on leave.
// - Host controls (mute / switch camera / beauty / end live) call
//   the real Agora engine. Ending a live marks the room ended in
//   the database, so it disappears from Home.
// - No fake PK battle, no fake scores, no fake beauty toast.
// ─────────────────────────────────────────────────────────────────
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';
import LiveVideo from '../agora/LiveVideo';
import RoomChat from '../components/RoomChat';
import GiftBar from '../components/GiftBar';
import ModerationPanel from '../components/ModerationPanel';

export default function LiveRoomScreen({ route, navigation }) {
  const room = (route.params && route.params.room) || null;
  const host = (route.params && route.params.host) || {};
  const isHost = Boolean(route.params && route.params.isHost);
  const { coins, profile, following, toggleFollow, showToast } = useApp();
  const [giftOpen, setGiftOpen] = useState(false);
  const [viewerCount, setViewerCount] = useState(
    (room && room.viewer_count) || 0
  );
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(false);
  const [beautyOn, setBeautyOn] = useState(false);
  const [modOpen, setModOpen] = useState(false);
  const [isMod, setIsMod] = useState(false);
  const videoRef = useRef(null);
  const countedRef = useRef(false);

  const roomId = room ? room.id : null;
  const isFollowing = host && host.id ? following.includes(host.id) : false;

  // Am I a moderator of this room (host, or a room admin)?
  useEffect(() => {
    if (!roomId || !profile) return undefined;
    if (isHost) {
      setIsMod(true);
      return undefined;
    }
    let cancelled = false;
    supabase
      .rpc('mlive_get_room_mod_state', { p_room_id: roomId })
      .then(({ data }) => {
        if (!cancelled && data) {
          setIsMod(
            (data.admins || []).some((a) => a.user_id === profile.id)
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [roomId, profile, isHost]);

  // Count this viewer (audience only), and un-count on leave.
  useEffect(() => {
    if (!roomId || isHost) return undefined;
    let cancelled = false;
    supabase
      .rpc('mlive_room_view', { p_room_id: roomId, p_delta: 1 })
      .then(({ data }) => {
        if (!cancelled && typeof data === 'number') {
          setViewerCount(data);
          countedRef.current = true;
        }
      });
    return () => {
      cancelled = true;
      if (countedRef.current) {
        supabase.rpc('mlive_room_view', { p_room_id: roomId, p_delta: -1 });
      }
    };
  }, [roomId, isHost]);

  // Poll the room row so the viewer count and ended state stay fresh.
  // Non-hosts are also removed if the host kicked or blocked them.
  useEffect(() => {
    if (!roomId) return undefined;
    const t = setInterval(async () => {
      const { data } = await supabase
        .from('mlive_rooms')
        .select('viewer_count,status')
        .eq('id', roomId)
        .maybeSingle();
      if (data) {
        setViewerCount(data.viewer_count || 0);
        if (data.status === 'ended') setEnded(true);
      }
      if (!isHost && profile) {
        const [{ data: kicks }, { data: blocks }] = await Promise.all([
          supabase
            .from('mlive_room_kicks')
            .select('id')
            .eq('room_id', roomId)
            .eq('user_id', profile.id)
            .limit(1),
          supabase
            .from('mlive_room_blocks')
            .select('id')
            .eq('room_id', roomId)
            .eq('user_id', profile.id)
            .limit(1),
        ]);
        if ((kicks && kicks.length > 0) || (blocks && blocks.length > 0)) {
          if (videoRef.current) videoRef.current.leave();
          showToast('You were removed from this room.');
          navigation.goBack();
        }
      }
    }, 10000);
    return () => clearInterval(t);
  }, [roomId, isHost, profile, navigation, showToast]);

  const endLive = async () => {
    if (!roomId) return;
    await supabase
      .from('mlive_rooms')
      .update({ status: 'ended', ended_at: new Date().toISOString() })
      .eq('id', roomId);
    if (videoRef.current) videoRef.current.leave();
    navigation.goBack();
    showToast('Live ended.');
  };

  if (!room) {
    return (
      <View style={styles.bg}>
        <Text style={styles.endedTitle}>This room is not available.</Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backLink}>← Back to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (ended && !isHost) {
    return (
      <View style={styles.bg}>
        <Text style={styles.endedTitle}>This live has ended.</Text>
        <Text style={styles.endedText}>
          {host.display_name || 'The host'} ended this live room.
        </Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backLink}>← Back to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.bg}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.topBtn}>✕ Exit</Text>
        </TouchableOpacity>
        <Text style={styles.hostName} numberOfLines={1}>
          {host.display_name || 'M Live Host'} · Lv{host.level || 1} · 👁{' '}
          {viewerCount.toLocaleString()}
        </Text>
        {!isHost && host.id ? (
          <TouchableOpacity onPress={() => toggleFollow(host.id)}>
            <Text style={[styles.follow, isFollowing && styles.following]}>
              {isFollowing ? 'Following ✓' : '+ Follow'}
            </Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.topBtn}> </Text>
        )}
      </View>

      <LiveVideo
        ref={videoRef}
        channel={`mlive-room-${room.id}`}
        role={isHost ? 'broadcaster' : 'audience'}
        style={styles.video}
      />

      <RoomChat roomId={room.id} dark />

      <View style={styles.actions}>
        {isHost ? (
          <>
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
              style={styles.actionBtn}
              onPress={() => {
                const next = !beautyOn;
                setBeautyOn(next);
                if (videoRef.current) videoRef.current.setBeauty(next);
              }}
            >
              <Text>✨ Beauty {beautyOn ? 'ON' : 'OFF'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionBtn, styles.endBtn]}
              onPress={endLive}
            >
              <Text style={styles.endBtnText}>■ End live</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => setModOpen(true)}
            >
              <Text>🛡️ Moderate</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={styles.actionBtn}
              onPress={() => showToast('❤️ Liked!')}
            >
              <Text>❤️ Like</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionBtn, styles.giftBtn]}
              onPress={() => setGiftOpen(!giftOpen)}
            >
              <Text style={styles.giftBtnText}>
                🎁 Gift · 🪙 {coins.toLocaleString()}
              </Text>
            </TouchableOpacity>
            {isMod ? (
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => setModOpen(true)}
              >
                <Text>🛡️ Moderate</Text>
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </View>

      {giftOpen && !isHost ? (
        <View style={styles.giftWrap}>
          <GiftBar roomId={room.id} dark />
        </View>
      ) : null}

      <ModerationPanel
        visible={modOpen}
        roomId={room.id}
        hostId={host.id}
        onClose={() => setModOpen(false)}
      />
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
  endBtn: { backgroundColor: '#ef4444' },
  endBtnText: { color: '#fff', fontWeight: 'bold' },
  endedText: { color: '#9ca3af', marginTop: 8, textAlign: 'center' },
  endedTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold', textAlign: 'center' },
  follow: {
    backgroundColor: COLORS.pink,
    borderRadius: 16,
    color: '#fff',
    fontWeight: 'bold',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  following: { backgroundColor: '#374151' },
  giftBtn: { backgroundColor: COLORS.pink },
  giftBtnText: { color: '#fff', fontWeight: 'bold' },
  giftWrap: { backgroundColor: '#1f2937', borderTopColor: '#374151', borderTopWidth: 1 },
  hostName: { color: '#fff', flex: 1, fontWeight: 'bold', textAlign: 'center' },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  topBtn: { color: '#fff', fontWeight: 'bold' },
  video: { height: 260, margin: 12 },
});
