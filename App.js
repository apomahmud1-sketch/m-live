// ─────────────────────────────────────────────────────────────────
// M Live — navigation root.
// - Auth gate: while the session is restoring, a loading screen.
//   No session → Login. Session → the main tabs.
// - The centre "+" is host-only: approved hosts get Go Live,
//   everyone else gets Apply to Become a Host.
// - Tab icons are Ionicons (not emoji) for a professional look.
// ─────────────────────────────────────────────────────────────────
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from './src/store';
import { COLORS } from './src/config';
import LoginScreen from './src/screens/LoginScreen';
import LegalScreen from './src/screens/LegalScreen';
import HomeScreen from './src/screens/HomeScreen';
import LiveRoomScreen from './src/screens/LiveRoomScreen';
import PartyScreen from './src/screens/PartyScreen';
import PartyRoomScreen from './src/screens/PartyRoomScreen';
import GoLiveScreen from './src/screens/GoLiveScreen';
import HostApplyScreen from './src/screens/HostApplyScreen';
import WalletScreen from './src/screens/WalletScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import MessagesScreen from './src/screens/MessagesScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import MatchScreen from './src/screens/MatchScreen';
import MatchCallScreen from './src/screens/MatchCallScreen';
import MatchHistoryScreen from './src/screens/MatchHistoryScreen';
import CheckInScreen from './src/screens/CheckInScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function Toast() {
  const { toast } = useApp();
  if (!toast) return null;
  return (
    <View style={styles.toast}>
      <Text style={styles.toastText}>{toast}</Text>
    </View>
  );
}

// Incoming 1-to-1 Match call banner. When someone matches me, the
// store's Realtime subscription sets incomingCall; I accept (host
// side of the call) or decline.
function IncomingCallOverlay() {
  const { incomingCall, acceptIncomingCall, declineIncomingCall, showToast } = useApp();
  const navigation = useNavigation();
  if (!incomingCall) return null;
  const { call, caller } = incomingCall;
  const accept = async () => {
    const res = await acceptIncomingCall();
    if (!res) return;
    navigation.navigate('MatchCall', {
      call: {
        call_id: res.call_id,
        channel: res.channel,
        price_per_min: res.price_per_min,
        free_match: res.free_match,
        grace_seconds: res.grace_seconds,
      },
      role: 'host',
      peer: {
        id: res.caller_id,
        display_name: res.caller_name,
        level: res.caller_level,
      },
    });
  };
  return (
    <View style={styles.incoming}>
      <Text style={styles.incomingTitle}>📞 Incoming 1-to-1 call</Text>
      <Text style={styles.incomingText}>
        {caller.display_name || 'Someone'} · Lv{caller.level || 1}
        {caller.country ? ` · ${caller.country}` : ''}
      </Text>
      <Text style={styles.incomingText}>
        You earn {(call.price_per_min || 0).toLocaleString()} coins / min
        {call.free_match ? ' · free match (first 2 min free)' : ''}
      </Text>
      <View style={styles.incomingBtns}>
        <TouchableOpacity
          style={[styles.incomingBtn, styles.declineBtn]}
          onPress={() => {
            declineIncomingCall();
            showToast('Call declined.');
          }}
        >
          <Text style={styles.incomingBtnText}>Decline</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.incomingBtn, styles.acceptBtn]}
          onPress={accept}
        >
          <Text style={styles.incomingBtnText}>Accept</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// Centre "+" — host-only rule: approved hosts get Go Live,
// everyone else gets Apply to Become a Host.
function GoLiveButton({ navigation }) {
  const { hostStatus } = useApp();
  return (
    <TouchableOpacity
      style={styles.plusBtn}
      onPress={() =>
        navigation.navigate(hostStatus === 'approved' ? 'GoLive' : 'HostApply')
      }
    >
      <Text style={styles.plusText}>+</Text>
    </TouchableOpacity>
  );
}

function TabIcon({ name, color, size }) {
  return <Ionicons name={name} size={size} color={color} />;
}

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.purple,
        tabBarInactiveTintColor: COLORS.grey,
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="home" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="PartyTab"
        component={PartyScreen}
        options={{
          tabBarLabel: 'Party',
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="people" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="GoLiveTab"
        component={HomeScreen}
        options={({ navigation }) => ({
          tabBarLabel: '',
          tabBarButton: () => <GoLiveButton navigation={navigation} />,
        })}
      />
      <Tab.Screen
        name="MessagesTab"
        component={MessagesScreen}
        options={{
          tabBarLabel: 'Messages',
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="chatbubbles" color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{
          tabBarLabel: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <TabIcon name="person" color={color} size={size} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

function Root() {
  const { session, authLoading } = useApp();

  if (authLoading) {
    return (
      <View style={styles.loading}>
        <Text style={styles.loadingLogo}>M Live</Text>
        <ActivityIndicator size="large" color={COLORS.purple} />
      </View>
    );
  }

  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {session ? (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="LiveRoom" component={LiveRoomScreen} />
            <Stack.Screen name="PartyRoom" component={PartyRoomScreen} />
            <Stack.Screen name="GoLive" component={GoLiveScreen} />
            <Stack.Screen name="HostApply" component={HostApplyScreen} />
            <Stack.Screen name="WalletTab" component={WalletScreen} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
            <Stack.Screen name="Match" component={MatchScreen} />
            <Stack.Screen name="MatchCall" component={MatchCallScreen} />
            <Stack.Screen name="MatchHistory" component={MatchHistoryScreen} />
            <Stack.Screen name="CheckIn" component={CheckInScreen} />
          </>
        ) : (
          <Stack.Screen name="Login" component={LoginScreen} />
        )}
        <Stack.Screen name="Terms" component={LegalScreen} initialParams={{ doc: 'terms' }} />
        <Stack.Screen name="Privacy" component={LegalScreen} initialParams={{ doc: 'privacy' }} />
      </Stack.Navigator>
      <IncomingCallOverlay />
      <Toast />
      <StatusBar style="auto" />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}

const styles = StyleSheet.create({
  acceptBtn: { backgroundColor: COLORS.green },
  declineBtn: { backgroundColor: '#ef4444' },
  incoming: {
    backgroundColor: '#111827',
    borderRadius: 16,
    bottom: 110,
    elevation: 8,
    left: 16,
    padding: 16,
    position: 'absolute',
    right: 16,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  incomingBtn: {
    borderRadius: 20,
    flex: 1,
    paddingVertical: 11,
  },
  incomingBtnText: { color: '#fff', fontWeight: 'bold', textAlign: 'center' },
  incomingBtns: { flexDirection: 'row', gap: 10, marginTop: 12 },
  incomingText: { color: '#d1d5db', fontSize: 13, marginTop: 4 },
  incomingTitle: { color: '#fff', fontSize: 16, fontWeight: 'bold' },
  loading: { alignItems: 'center', backgroundColor: '#fff', flex: 1, justifyContent: 'center' },
  loadingLogo: { color: COLORS.purpleDark, fontSize: 32, fontWeight: 'bold', marginBottom: 20 },
  plusBtn: {
    alignItems: 'center',
    backgroundColor: COLORS.pink,
    borderRadius: 28,
    elevation: 6,
    height: 56,
    justifyContent: 'center',
    marginTop: -18,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    width: 56,
  },
  plusText: { color: '#fff', fontSize: 32, fontWeight: 'bold', lineHeight: 34 },
  toast: {
    backgroundColor: 'rgba(0,0,0,0.85)',
    borderRadius: 20,
    bottom: 100,
    left: 40,
    paddingHorizontal: 18,
    paddingVertical: 10,
    position: 'absolute',
    right: 40,
  },
  toastText: { color: '#fff', textAlign: 'center' },
});
