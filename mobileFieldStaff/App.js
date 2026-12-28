import 'react-native-get-random-values';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MaterialIcons, MaterialCommunityIcons } from '@expo/vector-icons';
import './src/i18n';
import { colors, homeColors } from './src/theme/tokens';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { SyncProvider } from './src/context/SyncContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import './src/services/BackgroundLocationService';
import { CallLogService } from './src/services/CallLogService';
import { BackgroundNotificationService } from './src/services/BackgroundNotificationService';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { CallProvider, useCall } from './src/context/CallContext';
import { CallNotificationService } from './src/services/CallNotificationService';
import { usePushTokenRegistration } from './src/hooks/usePushTokenRegistration';
import IncomingCallScreen from './src/screens/IncomingCallScreen';
import ActiveCallScreen from './src/screens/ActiveCallScreen';

import {
  HomeScreen,
  CustomersScreen,
  NearbyScreen,
  MyWorkScreen,
  ProfileScreen,
  CustomerProfileScreen,
  VisitModeScreen,
  QuickRequirementScreen,
  AddCustomerScreen,
  LoginScreen,
  NotificationsScreen,
  VisitSummaryScreen,
  SchemeDetailScreen,
  MessagesInboxScreen,
  NewChatScreen,
  ChatConversationScreen,
  MyVisitsScreen,
  MyOrdersScreen,
  OrderDetailScreen,
  MyActivityScreen,
  ExpenseListScreen,
  ReconciliationScreen,
  OrderConfirmationScreen,
  NewGroupScreen,
  CallHistoryScreen,
  AttendanceScreen,
  AttendanceHistoryScreen,
  LeaveRequestsScreen,
  LeaveApplicationScreen,
  VisitorRegisterScreen,
  FarmerFirstVisitSurveyScreen,
  MyFarmerOpportunitiesScreen
} from './src/screens';
import { NotificationProvider, useNotifications } from './src/context/NotificationContext';
import { VisitProvider } from './src/context/VisitContext';

// ─── Global Call Overlay ───────────────────────────────────────────────────────
// Rendered above all navigation so it appears on any screen
function GlobalCallOverlay() {
  const { callState, isIncoming } = useCall() || {};
  if (callState === 'RINGING' && isIncoming) return <IncomingCallScreen />;
  if (
    callState === 'INITIATING' ||
    (callState === 'RINGING' && !isIncoming) ||
    callState === 'ACCEPTED' ||
    callState === 'CONNECTING' ||
    callState === 'CONNECTED' ||
    callState === 'FAILED'
  ) {
    return <ActiveCallScreen />;
  }
  return null;
}

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// [focused, not focused]
const TAB_ICONS = {
  Home: ['home', 'home-outline'],
  Customers: ['account-group', 'account-group-outline'],
  Nearby: ['map-marker', 'map-marker-outline'],
  'My Work': ['clipboard-text', 'clipboard-text-outline'],
  Messages: ['message-text', 'message-text-outline'],
  Profile: ['account', 'account-outline'],
};

function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ color, focused }) => (
          <MaterialCommunityIcons name={TAB_ICONS[route.name][focused ? 0 : 1]} size={22} color={color} />
        ),
        tabBarActiveTintColor: homeColors.blue,
        tabBarInactiveTintColor: homeColors.textMuted,
        headerShown: false,
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Customers" component={CustomersScreen} />
      <Tab.Screen name="Nearby" component={NearbyScreen} />
      <Tab.Screen name="My Work" component={MyWorkScreen} />
      <Tab.Screen name="Messages" component={MessagesInboxScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

function RootNavigator() {
  const { session, staffProfile, loading } = useAuth();
  const { routePendingColdStart } = useNotifications();
  usePushTokenRegistration();

  // After successful auth, attempt to route any cold-start pending notification.
  React.useEffect(() => {
    if (!session || !staffProfile) return;

    CallLogService.requestPermissions().then((granted) => {
      if (granted) {
        CallLogService.syncCallLogs(session.user.id);
      }
    });
    CallLogService.initAppStateListener();

    // Route any cold-start notification that was stored before nav was ready
    const timer = setTimeout(() => {
      routePendingColdStart();
    }, 600); // slight delay to ensure nav stack is fully mounted

    return () => {
      CallLogService.destroy();
      clearTimeout(timer);
    };
  }, [session, staffProfile]);

  // If loading or resolving identity, LoginScreen handles loading/error state
  if (!session || !staffProfile) {
    return <LoginScreen />;
  }

  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surfaceContainerLowest },
        headerTintColor: colors.onSurface,
        headerTitleStyle: { fontWeight: 'bold' },
      }}
    >
      <Stack.Screen 
        name="MainTabs" 
        component={MainTabs} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="Notifications" 
        component={NotificationsScreen} 
        options={{ title: 'Notifications' }} 
      />
      <Stack.Screen 
        name="CustomerProfile" 
        component={CustomerProfileScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="VisitMode" 
        component={VisitModeScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="QuickRequirement" 
        component={QuickRequirementScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="OrderConfirmation" 
        component={OrderConfirmationScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="VisitSummary" 
        component={VisitSummaryScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="AddCustomer" 
        component={AddCustomerScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="SchemeDetail" 
        component={SchemeDetailScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="NewChat" 
        component={NewChatScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="NewGroup" 
        component={NewGroupScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="ChatConversation" 
        component={ChatConversationScreen} 
        options={{ headerShown: false }}
      />
      <Stack.Screen 
        name="MyVisits" 
        component={MyVisitsScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="MyOrders" 
        component={MyOrdersScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="OrderDetail" 
        component={OrderDetailScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="MyActivity" 
        component={MyActivityScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="ExpenseList" 
        component={ExpenseListScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="Reconciliation" 
        component={ReconciliationScreen} 
        options={{ headerShown: false }} 
      />
      <Stack.Screen 
        name="CallHistory" 
        component={CallHistoryScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Attendance"
        component={AttendanceScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="AttendanceHistory"
        component={AttendanceHistoryScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="LeaveRequests"
        component={LeaveRequestsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="LeaveApplication"
        component={LeaveApplicationScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="VisitorRegister"
        component={VisitorRegisterScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="FarmerFirstVisitSurvey"
        component={FarmerFirstVisitSurveyScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="MyFarmerOpportunities"
        component={MyFarmerOpportunitiesScreen}
        options={{ headerShown: false }}
      />
    </Stack.Navigator>
  );
}

import { navigationRef } from './src/navigation/RootNavigation';

export default function App() {
  React.useEffect(() => {
    const loadLanguage = async () => {
      try {
        const lang = await AsyncStorage.getItem('@app_language');
        if (lang) {
          const i18next = require('i18next').default;
          if (i18next && i18next.changeLanguage) {
            i18next.changeLanguage(lang);
          }
        }
      } catch (e) {
        console.error('Failed to load language', e);
      }
    };
    loadLanguage();

    const setupNotifications = async () => {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('chat_messages', {
          name: 'Shubh Labh Messages',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#0061A4',
          sound: true,
        });
      }
      
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      if (existingStatus !== 'granted') {
        await Notifications.requestPermissionsAsync();
      }

      BackgroundNotificationService.registerTask();

      // Set up call notification channel and categories
      await CallNotificationService.setupCallChannel();
      await CallNotificationService.registerCallCategory();
    };
    setupNotifications();
  }, []);

  return (
    <AuthProvider>
      <NotificationProvider>
        <SyncProvider>
          <VisitProvider>
            <CallProvider>
              <NavigationContainer ref={navigationRef}>
                <RootNavigator />
                <GlobalCallOverlay />
                <StatusBar style="auto" />
              </NavigationContainer>
            </CallProvider>
          </VisitProvider>
        </SyncProvider>
      </NotificationProvider>
    </AuthProvider>
  );
}
