// ─────────────────────────────────────────────────────────────────
// M Live — real live video (Agora), and ONLY here.
//
// - Fetches a short-lived token from the token server, then joins
//   the channel with react-native-agora. The token uid is derived
//   from the signed-in user so it always matches joinChannel.
// - Audience: shows the host's remote video (or an honest "waiting
//   for the host" state). Broadcaster: shows the local preview.
// - Errors are shown honestly — including err 110 (invalid token),
//   which means the token server's certificate does not match the
//   Agora project and needs fixing on the server side. We NEVER
//   pretend video is playing when it is not.
// - In Expo Go the native module is missing: we say so plainly.
// ─────────────────────────────────────────────────────────────────
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AGORA_APP_ID, AGORA_APP_ID_IS_PLACEHOLDER, COLORS } from '../config';
import { fetchAgoraToken, numericUid } from './token';
import { useApp } from '../store';

function friendlyError(err) {
  const msg = String((err && err.message) || err || '');
  if (/110/.test(msg) || /invalid token/i.test(msg)) {
    return 'Live video could not connect (invalid token). The video service is being fixed — please try again later.';
  }
  if (/timed out|abort|network|fetch/i.test(msg)) {
    return 'Could not reach the video server. Check your connection and tap Retry.';
  }
  return msg || 'Live video could not start.';
}

const LiveVideo = forwardRef(function LiveVideo(
  { channel = 'mlive-room-1', role = 'audience', duo = false, style, onJoined, onLeft, onRemoteChange },
  ref
) {
  const { profile } = useApp();
  const [phase, setPhase] = useState('idle'); // idle | joining | joined | error
  const [error, setError] = useState('');
  const [remoteUids, setRemoteUids] = useState([]);
  const [Agora, setAgora] = useState(null);
  const engineRef = useRef(null);
  const joinedRef = useRef(false);
  const channelRef = useRef(channel);
  channelRef.current = channel;

  // Lazy-load the native module so the app still runs in Expo Go
  // (where the module does not exist) with a clear message.
  useEffect(() => {
    let mounted = true;
    try {
      // eslint-disable-next-line global-require
      const mod = require('react-native-agora');
      if (mounted) setAgora(mod);
    } catch (e) {
      if (mounted) {
        setError(
          'Live video needs a dev build or APK — it does not work in Expo Go.'
        );
        setPhase('error');
      }
    }
    return () => {
      mounted = false;
    };
  }, []);

  const leave = useCallback(async () => {
    const engine = engineRef.current;
    if (engine && joinedRef.current) {
      try {
        await engine.leaveChannel();
      } catch (e) {
        // ignore — we are leaving anyway
      }
      joinedRef.current = false;
    }
    if (engine) {
      try {
        engine.release();
      } catch (e) {
        // ignore
      }
      engineRef.current = null;
    }
    if (onLeft) onLeft();
  }, [onLeft]);

  useEffect(() => () => {
    leave();
  }, [leave]);

  const join = useCallback(async () => {
    if (!Agora || AGORA_APP_ID_IS_PLACEHOLDER) return;
    if (joinedRef.current || phase === 'joining') return;
    setError('');
    setPhase('joining');
    let engine = engineRef.current;
    try {
      const uid = profile ? numericUid(profile.id) : Math.floor(Math.random() * 2000000000) + 1;
      const token = await fetchAgoraToken(
        channelRef.current,
        uid,
        role === 'broadcaster' ? 'broadcaster' : 'audience'
      );
      if (!engine) {
        engine = Agora.createAgoraRtcEngine();
        engineRef.current = engine;
        engine.initialize({
          appId: AGORA_APP_ID,
          channelProfile:
            Agora.ChannelProfileType.ChannelProfileLiveBroadcasting,
        });
        engine.registerEventHandler({
          onJoinChannelSuccess: () => {
            joinedRef.current = true;
            setPhase('joined');
            if (onJoined) onJoined();
          },
          onUserJoined: (_connection, uid2) => {
            setRemoteUids((u) => (u.includes(uid2) ? u : [...u, uid2]));
          },
          onUserOffline: (_connection, uid2) => {
            setRemoteUids((u) => u.filter((x) => x !== uid2));
          },
          onError: (err, msg) => {
            setError(friendlyError(`${err} ${msg || ''}`));
            setPhase('error');
          },
          onLeaveChannel: () => {
            joinedRef.current = false;
            setRemoteUids([]);
          },
        });
        engine.enableVideo();
        if (role === 'broadcaster') {
          engine.setClientRole(
            Agora.ClientRoleType.ClientRoleBroadcaster
          );
          engine.startPreview();
        } else {
          engine.setClientRole(Agora.ClientRoleType.ClientRoleAudience);
        }
      }
      await engine.joinChannel(token, channelRef.current, uid, {
        clientRoleType:
          role === 'broadcaster'
            ? Agora.ClientRoleType.ClientRoleBroadcaster
            : Agora.ClientRoleType.ClientRoleAudience,
      });
    } catch (e) {
      setError(friendlyError(e));
      setPhase('error');
      try {
        if (engine) engine.release();
      } catch (_e) {
        // ignore
      }
      engineRef.current = null;
    }
  }, [Agora, role, profile, phase, onJoined]);

  // Tell the parent when a remote user joins/leaves (used by
  // 1-to-1 calls to know the other side connected).
  useEffect(() => {
    if (onRemoteChange) onRemoteChange(remoteUids.length);
  }, [remoteUids.length, onRemoteChange]);

  // Auto-join once the native module is ready.
  const autoJoined = useRef(false);
  useEffect(() => {
    if (Agora && !AGORA_APP_ID_IS_PLACEHOLDER && !autoJoined.current) {
      autoJoined.current = true;
      join();
    }
  }, [Agora, join]);

  useImperativeHandle(ref, () => ({
    switchCamera: () => {
      try {
        if (engineRef.current) engineRef.current.switchCamera();
      } catch (e) {
        // ignore
      }
    },
    setMuted: (muted) => {
      try {
        if (engineRef.current) engineRef.current.muteLocalAudioStream(muted);
      } catch (e) {
        // ignore
      }
    },
    setBeauty: (on) => {
      try {
        if (engineRef.current) {
          engineRef.current.setBeautyEffectOptions(on, {
            lighteningContrastLevel: 1,
            lighteningLevel: 0.7,
            smoothnessLevel: 0.8,
            rednessLevel: 0.3,
          });
        }
      } catch (e) {
        // ignore
      }
    },
    leave,
    retry: () => {
      autoJoined.current = true;
      join();
    },
  }));

  if (AGORA_APP_ID_IS_PLACEHOLDER) {
    return (
      <View style={[styles.box, style]}>
        <Text style={styles.emoji}>📹</Text>
        <Text style={styles.title}>Live video is not configured</Text>
        <Text style={styles.text}>
          The Agora App ID is missing. Add it in app.json → extra → AGORA_APP_ID.
        </Text>
      </View>
    );
  }

  if (phase === 'error') {
    return (
      <View style={[styles.box, style]}>
        <Text style={styles.emoji}>⚠️</Text>
        <Text style={styles.title}>Live video could not start</Text>
        <Text style={styles.text}>{error}</Text>
        <TouchableOpacity
          style={styles.btn}
          onPress={() => {
            setError('');
            setPhase('idle');
            autoJoined.current = true;
            join();
          }}
        >
          <Text style={styles.btnText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (phase === 'joining' || phase === 'idle' || !Agora) {
    return (
      <View style={[styles.box, style]}>
        <ActivityIndicator size="large" color={COLORS.pink} />
        <Text style={[styles.text, styles.waiting]}>
          {phase === 'joining' ? 'Connecting to live video…' : 'Starting video…'}
        </Text>
      </View>
    );
  }

  const RtcSurfaceView = Agora.RtcSurfaceView;
  const isBroadcaster = role === 'broadcaster';

  if (isBroadcaster) {
    // 1-to-1 (duo): the other person's video is the main view and
    // my own camera is a small picture-in-picture. Until they join,
    // show my camera full-screen with a waiting note.
    if (duo) {
      if (remoteUids.length === 0) {
        return (
          <View style={[styles.videoWrap, style]}>
            <RtcSurfaceView style={styles.video} canvas={{ uid: 0 }} />
            <View style={styles.waitingBadge}>
              <Text style={styles.liveText}>Waiting for the other person…</Text>
            </View>
          </View>
        );
      }
      return (
        <View style={[styles.videoWrap, style]}>
          <RtcSurfaceView style={styles.video} canvas={{ uid: remoteUids[0] }} />
          <View style={styles.pip}>
            <RtcSurfaceView style={styles.pipVideo} canvas={{ uid: 0 }} />
          </View>
          <View style={styles.liveBadge}>
            <Text style={styles.liveText}>● LIVE — 1-to-1</Text>
          </View>
        </View>
      );
    }
    return (
      <View style={[styles.videoWrap, style]}>
        <RtcSurfaceView style={styles.video} canvas={{ uid: 0 }} />
        <View style={styles.liveBadge}>
          <Text style={styles.liveText}>● LIVE — you</Text>
        </View>
      </View>
    );
  }

  if (remoteUids.length === 0) {
    return (
      <View style={[styles.box, style]}>
        <Text style={styles.emoji}>📹</Text>
        <Text style={styles.title}>Waiting for the host…</Text>
        <Text style={styles.text}>
          You joined the room. The host's video will appear here as soon as
          they are on camera.
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.videoWrap, style]}>
      {remoteUids.slice(0, 4).map((uid) => (
        <RtcSurfaceView
          key={uid}
          style={remoteUids.length > 1 ? styles.videoTile : styles.video}
          canvas={{ uid }}
        />
      ))}
      <View style={styles.liveBadge}>
        <Text style={styles.liveText}>● LIVE</Text>
      </View>
    </View>
  );
});

export default LiveVideo;

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    backgroundColor: '#1f2937',
    borderRadius: 12,
    justifyContent: 'center',
    padding: 20,
  },
  btn: {
    backgroundColor: COLORS.purple,
    borderRadius: 20,
    marginTop: 14,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  btnText: { color: '#fff', fontWeight: 'bold' },
  emoji: { fontSize: 40, marginBottom: 8 },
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
  pip: {
    borderColor: '#fff',
    borderRadius: 10,
    borderWidth: 2,
    bottom: 10,
    height: 150,
    overflow: 'hidden',
    position: 'absolute',
    right: 10,
    width: 105,
  },
  pipVideo: { height: '100%', width: '100%' },
  text: { color: '#d1d5db', fontSize: 13, lineHeight: 20, textAlign: 'center' },
  title: { color: '#fff', fontSize: 16, fontWeight: 'bold', marginBottom: 8, textAlign: 'center' },
  video: { height: '100%', width: '100%' },
  videoTile: { flex: 1 },
  videoWrap: {
    backgroundColor: '#000',
    borderRadius: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    overflow: 'hidden',
  },
  waiting: { marginTop: 12 },
  waitingBadge: {
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 8,
    bottom: 10,
    left: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    position: 'absolute',
  },
});
