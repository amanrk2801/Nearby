import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { AccountGate } from '@/features/account/account-gate';
import { fonts, useTheme } from '@/theme';

type IconName = 'navigate-circle' | 'chatbubbles' | 'person-circle';

// Without its own label, a tab is read out with the icon font's raw character in front.
const tab = (title: string, name: IconName) => ({
  title,
  tabBarAccessibilityLabel: title,
  tabBarIcon: icon(name),
});

const icon = (name: IconName) =>
  function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return <Ionicons name={focused ? name : `${name}-outline`} size={26} color={color as string} />;
  };

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <AccountGate>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: theme.text,
          tabBarInactiveTintColor: theme.textMuted,
          tabBarLabelStyle: { fontFamily: fonts.strong, fontSize: 12 },
          tabBarStyle: { backgroundColor: theme.surface, borderTopColor: theme.border },
        }}
      >
        <Tabs.Screen name="nearby" options={tab('Nearby', 'navigate-circle')} />
        <Tabs.Screen name="matches" options={tab('Matches', 'chatbubbles')} />
        <Tabs.Screen name="profile" options={tab('Profile', 'person-circle')} />
      </Tabs>
    </AccountGate>
  );
}
