import { Tabs, useRouter } from 'expo-router';
import { useEffect, useState, type ComponentProps } from 'react';
import { Animated as RNAnimated, Easing, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeOut, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addWater } from '../../core/db/repo';
import { useHiddenTabs, useLayout, type TabName } from '../../core/store/layouts';
import { useSettings } from '../../core/store/settings';
import { dateKey } from '../../lib/dates';
import { activeWorkout, startWorkout } from '../../modules/workouts/repo';
import { EASE_OUT, SPRING, TAP_SPRING } from '../../ui/motion';
import { useTheme } from '../../core/theme/ThemeProvider';
import { SPACE } from '../../core/theme/typography';
import { useLive } from '../../modules/gps/tracker';
import { AchievementWatcher } from '../../modules/ranks/RanksSummary';
import { BarBackground } from '../../ui/BarBackground';
import { Icon, type IconName } from '../../ui/Icon';
import { PressableScale } from '../../ui/PressableScale';
import { Text } from '../../ui/Text';
import { toast } from '../../ui/Toast';
import { useScreenSize } from '../../ui/responsive';
import { GymMark } from '../../modules/gym/components';
import { useGym } from '../../modules/gym/store';

type BottomTabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Hidden tabs, plus Book until the person is in a gym. */
function useTabsHidden(): TabName[] {
  const hidden = useHiddenTabs();
  const inGym = useGym((s) => s.account != null && s.gym != null);
  return inGym || hidden.includes('book') ? hidden : [...hidden, 'book'];
}

/**
 * Tab switch without the dip: the new tab (drawn on top) fades in over the old one, which stays
 * solid underneath until it is covered, while both glide a little in the direction of travel.
 * Progress runs from ±1 to 0 for the tab coming in and from 0 to ±1 for the one leaving.
 */
const TAB_TRANSITION = {
  animation: 'shift',
  transitionSpec: { animation: 'timing', config: { duration: 400, easing: Easing.bezier(0.4, 0, 0.2, 1) } },
  sceneStyleInterpolator: ({ current }: { current: { progress: RNAnimated.AnimatedInterpolation<number> } }) => ({
    sceneStyle: {
      opacity: current.progress.interpolate({ inputRange: [-1, -0.5, 0, 0.5, 1], outputRange: [0, 1, 1, 1, 0] }),
      transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-28, 0, 28] }) }],
    },
  }),
} as const;

const TAB_ICONS: Record<string, IconName> = {
  index: 'home',
  book: 'calendar',
  food: 'utensils',
  train: 'dumbbell',
  progress: 'chart',
  you: 'user',
};

/** The icon springs up a touch when its tab becomes active. */
function TabIcon({ name, color, focused }: { name: IconName; color: string; focused: boolean }) {
  const lift = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    lift.value = withSpring(focused ? 1 : 0, TAP_SPRING);
  }, [focused, lift]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -2 * lift.value }, { scale: 1 + 0.06 * lift.value }] }));
  return (
    <Animated.View style={style}>
      <Icon name={name} size={23} color={color} strokeWidth={focused ? 2.4 : 2} />
    </Animated.View>
  );
}

function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const recording = useLive((s) => s.status !== 'idle');
  const { wide, rail, railLabels } = useScreenSize();
  const gym = useGym((s) => s.gym);
  const rotation = useSharedValue(0);
  useEffect(() => {
    rotation.value = withSpring(menuOpen ? 1 : 0, SPRING);
  }, [menuOpen, rotation]);
  const plusStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value * 45}deg` }] }));

  const quick = useLayout('quick');
  const ACTIONS: Record<string, { icon: IconName; label: string; onPress: () => void }> = {
    logFood: { icon: 'utensils', label: 'Log food', onPress: () => router.push('/log-food') },
    weighIn: { icon: 'scale', label: 'Weigh in', onPress: () => router.push('/log-weight') },
    quickAdd: { icon: 'flame', label: 'Quick add calories', onPress: () => router.push('/quick-add') },
    recipes: { icon: 'sparkles', label: 'Recipe ideas', onPress: () => router.push('/recipes') },
    water: {
      icon: 'droplet',
      label: 'Add a glass of water',
      onPress: () => {
        addWater(dateKey(), 250);
        toast('Added 250 ml');
      },
    },
    workout: {
      icon: 'dumbbell',
      label: activeWorkout() ? 'Resume workout' : 'Start workout',
      onPress: () => {
        startWorkout();
        router.push('/workout');
      },
    },
    logWorkout: { icon: 'check', label: 'Log finished workout', onPress: () => router.push('/quick-workout') },
    record: { icon: 'navigation', label: recording ? 'Return to recording' : 'Record run or ride', onPress: () => router.push('/record') },
    logCardio: { icon: 'footprints', label: 'Log cardio', onPress: () => router.push('/log-cardio') },
    intervals: { icon: 'timer', label: 'Interval timer', onPress: () => router.push('/interval-timer') },
    checkIn: { icon: 'heartPulse', label: 'Readiness check-in', onPress: () => router.push('/recovery') },
    logMarker: { icon: 'heartPulse', label: 'Log health marker', onPress: () => router.push('/log-marker') },
    photo: { icon: 'user', label: 'Progress photo', onPress: () => router.push('/photos') },
    measure: { icon: 'ruler', label: 'Measurements', onPress: () => router.push('/log-measurements') },
  };
  const actions = quick.map((id) => ACTIONS[id]).filter(Boolean);

  // expo-router turns `href: null` into a hidden item style, so filter by name.
  const hidden = useTabsHidden();
  const routes = state.routes.filter((r) => !hidden.includes(r.name as never));
  const middle = Math.ceil(routes.length / 2);
  const focusedName = state.routes[state.index]?.name;
  // Mount the other tabs once the first screen has settled, so the first visit slides in without a stall.
  useEffect(() => {
    const id = setTimeout(() => routes.forEach((r) => r.key !== state.routes[state.index]?.key && navigation.preload(r.name)), 1200);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A tab switched off while open hands over to Today.
  useEffect(() => {
    if (focusedName && hidden.includes(focusedName as never)) navigation.navigate('index');
  }, [focusedName, hidden, navigation]);

  const renderTab = (route: (typeof routes)[number]) => {
    const index = state.routes.indexOf(route);
    const focused = state.index === index;
    const { options } = descriptors[route.key];
    const color = focused ? colors.text : colors.textTertiary;
    return (
      <PressableScale
        key={route.key}
        feedback="selection"
        scaleTo={0.9}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={options.title}
        style={styles.tab}
        onPress={() => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        }}
      >
        <TabIcon name={TAB_ICONS[route.name] ?? 'grid'} color={color} focused={focused} />
        <Text variant="caption" color={color} weight={focused ? 'semibold' : 'medium'} style={{ fontSize: 10.5 }}>
          {options.title}
        </Text>
      </PressableScale>
    );
  };

  if (wide) {
    // Computers: a rail down the left with the same tabs and quick actions.
    return (
      <>
        <View style={[styles.rail, { width: rail, paddingTop: insets.top + SPACE.lg, backgroundColor: colors.surface, borderRightColor: colors.separator }]}>
          <View style={[styles.railBrand, !railLabels && { justifyContent: 'center' }]}>
            {gym && <GymMark name={gym.name} brand={gym.branding} size={railLabels ? 36 : 44} />}
            {(railLabels || !gym?.branding.logo_url) && (
              <Text variant={railLabels ? 'headline' : 'caption'} weight="bold" numberOfLines={2} style={{ flex: 1 }} align={railLabels ? 'left' : 'center'}>
                {gym?.name ?? 'metakai'}
              </Text>
            )}
          </View>
          {actions.length > 0 && (
            <PressableScale
              feedback="medium"
              scaleTo={0.96}
              accessibilityLabel="Quick actions"
              onPress={() => setMenuOpen((o) => !o)}
              style={[styles.railNew, { backgroundColor: colors.accent }, !railLabels && styles.railNewCompact]}
            >
              <Animated.View style={plusStyle}>
                <Icon name="plus" size={22} color={colors.onAccent} strokeWidth={2.6} />
              </Animated.View>
              {railLabels && (
                <Text variant="headline" color={colors.onAccent}>
                  New
                </Text>
              )}
            </PressableScale>
          )}
          {routes.map((route) => {
            const index = state.routes.indexOf(route);
            const focused = state.index === index;
            const { options } = descriptors[route.key];
            const color = focused ? colors.text : colors.textSecondary;
            return (
              <PressableScale
                key={route.key}
                feedback="selection"
                scaleTo={0.97}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.title}
                style={[styles.railTab, { backgroundColor: focused ? colors.fill : 'transparent' }, !railLabels && styles.railTabCompact]}
                onPress={() => {
                  const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                  if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
                }}
              >
                <Icon name={TAB_ICONS[route.name] ?? 'grid'} size={22} color={color} strokeWidth={focused ? 2.4 : 2} />
                <Text variant={railLabels ? 'body' : 'caption'} color={color} weight={focused ? 'semibold' : 'medium'}>
                  {options.title}
                </Text>
              </PressableScale>
            );
          })}
        </View>
        {menuOpen && (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)} style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} accessibilityLabel="Close menu" />
            <ScrollView style={[styles.railMenu, { left: rail + SPACE.md, top: insets.top + 72, maxHeight: height - insets.top - 96 }]} contentContainerStyle={{ gap: 8 }}>
              {actions.map((a) => (
                <PressableScale
                  key={a.label}
                  feedback="light"
                  onPress={() => {
                    setMenuOpen(false);
                    a.onPress();
                  }}
                  style={[styles.menuItem, { backgroundColor: colors.surfaceRaised }]}
                >
                  <View style={[styles.menuIcon, { backgroundColor: colors.accentSoft }]}>
                    <Icon name={a.icon} size={18} color={colors.accent} />
                  </View>
                  <Text variant="headline">{a.label}</Text>
                </PressableScale>
              ))}
            </ScrollView>
          </Animated.View>
        )}
      </>
    );
  }

  return (
    <>
      {menuOpen && (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(150)} style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} accessibilityLabel="Close menu" />
          <ScrollView
            style={[styles.menu, { bottom: Math.max(insets.bottom, 10) + 80, maxHeight: height - insets.top - Math.max(insets.bottom, 10) - 100 }]}
            contentContainerStyle={styles.menuContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.menuColumn}>
              {actions.map((a, i) => (
                <Animated.View
                  key={a.label}
                  entering={FadeInDown.duration(260)
                    .delay((actions.length - 1 - i) * 40)
                    .easing(EASE_OUT)}
                >
                  <PressableScale
                    feedback="light"
                    onPress={() => {
                      setMenuOpen(false);
                      a.onPress();
                    }}
                    style={[styles.menuItem, { backgroundColor: colors.surfaceRaised }]}
                  >
                    <View style={[styles.menuIcon, { backgroundColor: colors.accentSoft }]}>
                      <Icon name={a.icon} size={18} color={colors.accent} />
                    </View>
                    <Text variant="headline">{a.label}</Text>
                  </PressableScale>
                </Animated.View>
              ))}
            </View>
          </ScrollView>
        </Animated.View>
      )}
      <View style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, 10) }]} pointerEvents="box-none">
        <View style={[styles.bar, { borderColor: colors.separator }]}>
          <BarBackground />
          {routes.slice(0, middle).map(renderTab)}
          {actions.length > 0 && (
            <PressableScale
              feedback="medium"
              scaleTo={0.88}
              accessibilityLabel="Quick actions"
              onPress={() => setMenuOpen((o) => !o)}
              style={[styles.plus, { backgroundColor: colors.accent }]}
            >
              <Animated.View style={plusStyle}>
                <Icon name="plus" size={26} color={colors.onAccent} strokeWidth={2.6} />
              </Animated.View>
            </PressableScale>
          )}
          {routes.slice(middle).map(renderTab)}
        </View>
      </View>
    </>
  );
}

let startApplied = false;

export default function TabsLayout() {
  const router = useRouter();
  const startTab = useSettings((s) => s.startTab);
  const hidden = useTabsHidden();
  const reduceMotion = useSettings((s) => s.reduceMotion);
  useEffect(() => {
    if (startApplied) return;
    startApplied = true;
    if (startTab !== 'index' && !hidden.includes(startTab)) router.navigate(`/(tabs)/${startTab}` as never);
  }, [router, startTab, hidden]);
  const foodEnabled = !hidden.includes('food');
  const trainEnabled = !hidden.includes('train');
  const bookEnabled = !hidden.includes('book');
  return (
    <>
      <AchievementWatcher />
      <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, ...(reduceMotion ? { animation: 'none' } : TAB_TRANSITION) }}>
        <Tabs.Screen name="index" options={{ title: 'Today' }} />
        <Tabs.Screen name="book" options={{ title: 'Book', href: bookEnabled ? undefined : null }} />
        <Tabs.Screen name="food" options={{ title: 'Food', href: foodEnabled ? undefined : null }} />
        <Tabs.Screen name="train" options={{ title: 'Train', href: trainEnabled ? undefined : null }} />
        <Tabs.Screen name="progress" options={{ title: 'Progress' }} />
        <Tabs.Screen name="you" options={{ title: 'You' }} />
      </Tabs>
    </>
  );
}

const styles = StyleSheet.create({
  rail: { position: 'absolute', left: 0, top: 0, bottom: 0, paddingHorizontal: 12, gap: 4, borderRightWidth: StyleSheet.hairlineWidth },
  railBrand: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, marginBottom: 16, minHeight: 44 },
  railNew: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, borderRadius: 24, paddingHorizontal: 18, marginBottom: 12 },
  railNewCompact: { width: 56, height: 56, borderRadius: 28, paddingHorizontal: 0, justifyContent: 'center', alignSelf: 'center' },
  railTab: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 48, borderRadius: 12, paddingHorizontal: 14 },
  railTabCompact: { flexDirection: 'column', gap: 4, height: 64, paddingHorizontal: 0, justifyContent: 'center' },
  railMenu: { position: 'absolute', width: 300, flexGrow: 0 },
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingHorizontal: 16 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 66,
    width: '100%',
    maxWidth: 440,
    borderRadius: 33,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, height: '100%' },
  menu: { position: 'absolute', left: 0, right: 0, flexGrow: 0 },
  menuContent: { alignItems: 'center', paddingTop: 10, flexGrow: 1, justifyContent: 'flex-end' },
  menuColumn: { gap: 10, alignItems: 'stretch', minWidth: 250, maxWidth: '92%' },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 20,
    borderRadius: 999,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  menuIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  plus: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', marginHorizontal: 6 },
});
