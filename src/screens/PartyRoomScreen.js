// ─────────────────────────────────────────────────────────────────
// M Live — Party Room (REAL).
// - Seats are REAL rows in mlive_party_seats: seat 1 is the host,
//   guests take seats 2–5 by tapping. Taking / leaving a seat
//   writes to the database and updates live for everyone.
// - Chat is real (mlive_party_messages) and gifts settle through
//   the mlive_send_gift RPC — the same as a Live Room.
// - Member count is the real counter, bumped on join / leave.
// ─────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../config';
import { supabase } from '../supabase/client';
import { useApp } from '../store';
import LiveVideo from '../agora/LiveVideo';
import RoomChat from '../components/RoomChat';
import GiftBar from '../components/GiftBar';

const SEATS = [1, 2, 3, 4, 5];

export default function PartyRoomScreen({ route, navigation }) {
  const party = (route.params && route.params.party) || null;
  const host = (route.params && route.params.host) || {};
  const { profile, coins, showToast } = useApp();
  const [seats, setSeats] = useState([]);
  const [memberCount, setMemberCount] = useState(
    (party && party.member_count) || 0
  );
  const [giftOpen, setGiftOpen] = useState(false);
  const [ended, setEnded] = useState(false);

  const partyId = party ? party.id : null;
  const mySeat = profile
    ? seats.find((s) => s.user_id === profile.id)
    : null;

  const loadSeats = useCallback(async () => {
    if (!partyId) return;
    const { data } = await supabase
      .from('mlive_party_seats')
      .select('*')
      .eq('party_id', partyId)
      .order('seat_no');
    if (data) setSeats(data);
  }, [partyId]);

  useEffect(() => {
    if (!partyId) return undefined;
    loadSeats();
    supabase.rpc('mlive_party_member', { p_party_id: partyId, p_delta: 1 }).then(({ data }) => {
      if (typeof data === 'number') setMemberCount(data);
    });
    const channel = supabase
      .channel(`mlive-seats-${partyId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mlive_party_seats', filter: `party_id=eq.${partyId}` },
        () => loadSeats()
      )
      .subscribe();
    const poll = setInterval(async () => {
      const { data } = await supabase
        .from('mlive_parties')
        .select('member_count,status')
        .eq('id', partyId)
        .maybeSingle();
      if (data) {
        setMemberCount(data.member_count || 0);
        if (data.status === 'ended') setEnded(true);
      }
      loadSeats();
    }, 8000);
    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
      supabase.rpc('mlive_party_member', { p_party_id: partyId, p_delta: -1 });
    };
  }, [partyId, loadSeats]);

  const takeSeat = async (seatNo) => {
    if (!profile || !partyId) return;
    if (mySeat) {
      // Leave the current seat first.
      await supabase
        .from('mlive_party_seats')
        .delete()
        .eq('party_id', partyId)
        .eq('user_id', profile.id);
      if (mySeat.seat_no === seatNo) {
        loadSeats();
        return;
      }
    }
    const { error } = await supabase.from('mlive_party_seats').insert({
      party_id: partyId,
      seat_no: seatNo,
      user_id: profile.id,
      user_name: profile.display_name || 'M Live User',
    });
    if (error) {
      showToast('That seat is taken — try another one.');
    } else {
      showToast(`You joined Party Seat ${seatNo} 🎤`);
    }
    loadSeats();
  };

  if (!party) {
    return (
      <View style={styles.bg}>
        <Text style={styles.endedTitle}>This party room is not available.</Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backLink}>← Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (ended) {
    return (
      <View style={styles.bg}>
        <Text style={styles.endedTitle}>This party has ended.</Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backLink}>← Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.bg}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.topBtn}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.title} numberOfLines={1}>
          {party.name}
        </Text>
        <Text style={styles.topBtn}>👥 {memberCount}</Text>
      </View>

      <LiveVideo
        channel={`mlive-party-${party.id}`}
        role="audience"
        style={styles.video}
      />

      <Text style={styles.seatTitle}>
        Party seats — 1 host + 4 guests (tap an empty seat to join)
      </Text>
      <View style={styles.seats}>
        {SEATS.map((s) => {
          const taken =
            s === 1
              ? { user_name: host.display_name || 'Host' }
              : seats.find((x) => x.seat_no === s);
          const isMine = mySeat && mySeat.seat_no === s;
          return (
            <TouchableOpacity
              key={s}
              style={[styles.seat, isMine && styles.mySeat]}
              disabled={s === 1}
              onPress={() => takeSeat(s)}
            >
              <Text style={styles.seatEmoji}>
                {s === 1 ? '👑' : taken ? '🙋' : '🪑'}
              </Text>
              <Text style={styles.seatText} numberOfLines={1}>
                {s === 1
                  ? 'Host'
                  : taken
                    ? isMine
                      ? 'You'
                      : taken.user_name
                    : `Seat ${s}`}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <RoomChat partyId={party.id} dark />

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.actionBtn, styles.giftBtn]}
          onPress={() => setGiftOpen(!giftOpen)}
        >
          <Text style={styles.giftBtnText}>
            🎁 Gift · 🪙 {coins.toLocaleString()}
          </Text>
        </TouchableOpacity>
      </View>
      {giftOpen ? (
        <View style={styles.giftWrap}>
          <GiftBar partyId={party.id} dark />
        </View>
      ) : null}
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
  endedTitle: { color: '#fff', fontSize: 18, fontWeight: 'bold', textAlign: 'center' },
  giftBtn: { backgroundColor: COLORS.pink },
  giftBtnText: { color: '#fff', fontWeight: 'bold' },
  giftWrap: { backgroundColor: '#1f2937', borderTopColor: '#374151', borderTopWidth: 1 },
  mySeat: { borderColor: COLORS.pink, borderWidth: 2 },
  seat: {
    alignItems: 'center',
    backgroundColor: '#1f2937',
    borderRadius: 12,
    padding: 14,
    width: '18%',
  },
  seatEmoji: { fontSize: 24 },
  seatText: { color: '#fff', fontSize: 11, marginTop: 4, textAlign: 'center' },
  seatTitle: {
    color: '#fff',
    fontSize: 14,
    fontWeight: 'bold',
    marginTop: 16,
    paddingHorizontal: 16,
  },
  seats: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between',
    marginTop: 12,
    paddingHorizontal: 16,
  },
  title: { color: '#fff', flex: 1, fontWeight: 'bold', textAlign: 'center' },
  topBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  topBtn: { color: '#fff', fontWeight: 'bold' },
  video: { height: 240, margin: 12 },
});
