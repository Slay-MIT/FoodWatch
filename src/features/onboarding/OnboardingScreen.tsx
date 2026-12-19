import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { completeOnboarding, saveAnthropicKey, saveGoals, saveProfile, useSettings } from '../../lib/settings';
import type { Goals } from '../../types/log';
import { Button, Card, NumberField, OptionList, ProgressRing, Segmented, font, radius, space, useTheme } from '../../ui';
import {
  cmToFtIn,
  ftInToCm,
  goalsFor,
  kgToLb,
  lbToKg,
  rebalance,
  validate,
  type Activity,
  type GoalKind,
  type Profile,
  type Sex,
  type Units,
} from './goals';

const STEPS = ['welcome', 'about', 'activity', 'goal', 'review', 'ai'] as const;
type Step = (typeof STEPS)[number];

const ACTIVITY_OPTIONS: { value: Activity; label: string; detail: string }[] = [
  { value: 'sedentary', label: 'Mostly sitting', detail: 'Desk job, little exercise' },
  { value: 'light', label: 'Lightly active', detail: 'Walks or light workouts 1 to 3 days a week' },
  { value: 'moderate', label: 'Moderately active', detail: 'Workouts 3 to 5 days a week' },
  { value: 'active', label: 'Very active', detail: 'Hard training 6 to 7 days a week' },
  { value: 'very', label: 'Athlete', detail: 'Physical job or training twice a day' },
];

const GOAL_OPTIONS: { value: GoalKind; label: string; detail: string }[] = [
  { value: 'lose', label: 'Lose fat', detail: 'About 0.5 kg (1 lb) a week' },
  { value: 'maintain', label: 'Stay where I am', detail: 'Eat what you burn' },
  { value: 'gain', label: 'Build muscle', detail: 'A small surplus with plenty of protein' },
];

const num = (s: string) => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

export default function OnboardingScreen() {
  const t = useTheme();
  const settings = useSettings();
  const [step, setStep] = useState<Step>('welcome');
  const index = STEPS.indexOf(step);

  // Form state is kept as text so fields can be cleared while typing.
  const prev = settings.profile;
  const [units, setUnits] = useState<Units>(prev?.units ?? 'metric');
  const [sex, setSex] = useState<Sex>(prev?.sex ?? 'male');
  const [age, setAge] = useState(prev ? String(prev.age) : '');
  const [cm, setCm] = useState(prev ? String(Math.round(prev.heightCm)) : '');
  const [ft, setFt] = useState(prev ? String(cmToFtIn(prev.heightCm).ft) : '');
  const [inch, setInch] = useState(prev ? String(cmToFtIn(prev.heightCm).inch) : '');
  const [kg, setKg] = useState(prev ? String(Math.round(prev.weightKg)) : '');
  const [lb, setLb] = useState(prev ? String(Math.round(kgToLb(prev.weightKg))) : '');
  const [activity, setActivity] = useState<Activity | undefined>(prev?.activity);
  const [goal, setGoal] = useState<GoalKind | undefined>(prev?.goal);
  const [showErrors, setShowErrors] = useState(false);
  const [kcalOverride, setKcalOverride] = useState<number | null>(null);
  const [apiKey, setApiKey] = useState(settings.anthropicKey);
  const [saving, setSaving] = useState(false);

  const heightCm = units === 'metric' ? num(cm) : ftInToCm(num(ft), num(inch));
  const weightKg = units === 'metric' ? num(kg) : lbToKg(num(lb));
  const errors = validate({ age: num(age), heightCm, weightKg });
  const profile: Profile | null =
    activity && goal ? { sex, age: num(age), heightCm, weightKg, activity, goal, units } : null;

  const suggested = useMemo(() => (profile ? goalsFor(profile) : null), [JSON.stringify(profile)]); // eslint-disable-line react-hooks/exhaustive-deps
  const goals: Goals | null = suggested ? (kcalOverride ? rebalance(suggested, kcalOverride) : suggested) : null;

  const switchUnits = (u: Units) => {
    // Carry typed values across so switching doesn't wipe the form.
    if (u === 'imperial' && units === 'metric') {
      if (num(cm)) {
        const h = cmToFtIn(num(cm));
        setFt(String(h.ft));
        setInch(String(h.inch));
      }
      if (num(kg)) setLb(String(Math.round(kgToLb(num(kg)))));
    } else if (u === 'metric' && units === 'imperial') {
      if (num(ft)) setCm(String(Math.round(ftInToCm(num(ft), num(inch)))));
      if (num(lb)) setKg(String(Math.round(lbToKg(num(lb)))));
    }
    setUnits(u);
  };

  const go = (to: Step) => {
    Haptics.selectionAsync().catch(() => {});
    setStep(to);
  };
  const next = () => go(STEPS[Math.min(index + 1, STEPS.length - 1)]);
  const back = () => go(STEPS[Math.max(index - 1, 0)]);

  const finish = async (withKey: boolean) => {
    setSaving(true);
    try {
      if (profile) await saveProfile(profile);
      if (goals) await saveGoals(goals);
      if (withKey && apiKey.trim()) await saveAnthropicKey(apiKey);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await completeOnboarding(); // root layout swaps to the tabs
    } finally {
      setSaving(false);
    }
  };

  const skipAll = async () => {
    setSaving(true);
    try {
      await completeOnboarding(); // keeps the default goals, editable in Settings
    } finally {
      setSaving(false);
    }
  };

  let body: ReactNode;
  let footer: ReactNode;

  switch (step) {
    case 'welcome':
      body = (
        <View style={{ alignItems: 'center', paddingTop: space.xxl }}>
          <Image source={require('../../../assets/icon.png')} style={styles.hero} />
          <Text style={[font.largeTitle, { color: t.text, marginTop: space.xl, textAlign: 'center' }]}>FoodWatch</Text>
          <Text style={[font.body, { color: t.muted, textAlign: 'center', marginTop: space.sm, lineHeight: 22 }]}>
            Snap your meals, see your calories and macros, and cook from what's already at home.
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: space.xxl, gap: space.lg }}>
            <Feature icon="camera" title="Photo logging" text="Take a picture and FoodWatch estimates calories and nutrients." />
            <Feature icon="pie-chart" title="Daily totals" text="Calories, protein, carbs, fat and fiber against your goals." />
            <Feature icon="basket" title="Pantry meal ideas" text="Meals you can make from your food at home, with nutrition." />
          </View>
        </View>
      );
      footer = (
        <>
          <Button title="Set up my goals" onPress={next} />
          <Button title="Skip for now" variant="ghost" onPress={skipAll} loading={saving} style={{ marginTop: space.xs }} />
        </>
      );
      break;

    case 'about':
      body = (
        <>
          <Heading title="About you" text="Used only to estimate how much energy you burn. It stays on this phone." />
          <Segmented
            options={[
              { value: 'metric', label: 'Metric' },
              { value: 'imperial', label: 'Imperial' },
            ]}
            value={units}
            onChange={switchUnits}
          />
          <Text style={[styles.label, { color: t.muted }]}>Sex (for the energy formula)</Text>
          <Segmented
            options={[
              { value: 'male', label: 'Male' },
              { value: 'female', label: 'Female' },
            ]}
            value={sex}
            onChange={setSex}
          />
          <View style={{ gap: space.md, marginTop: space.lg }}>
            <NumberField label="Age" value={age} onChangeText={setAge} unit="years" placeholder="30" error={showErrors ? errors.age : undefined} />
            {units === 'metric' ? (
              <NumberField label="Height" value={cm} onChangeText={setCm} unit="cm" placeholder="175" error={showErrors ? errors.height : undefined} />
            ) : (
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <NumberField label="Height" value={ft} onChangeText={setFt} unit="ft" placeholder="5" error={showErrors ? errors.height : undefined} />
                <NumberField label=" " value={inch} onChangeText={setInch} unit="in" placeholder="10" />
              </View>
            )}
            {units === 'metric' ? (
              <NumberField label="Weight" value={kg} onChangeText={setKg} unit="kg" placeholder="75" error={showErrors ? errors.weight : undefined} />
            ) : (
              <NumberField label="Weight" value={lb} onChangeText={setLb} unit="lb" placeholder="165" error={showErrors ? errors.weight : undefined} />
            )}
          </View>
        </>
      );
      footer = (
        <Button
          title="Continue"
          onPress={() => {
            if (Object.keys(errors).length) {
              setShowErrors(true);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
              return;
            }
            next();
          }}
        />
      );
      break;

    case 'activity':
      body = (
        <>
          <Heading title="How active are you?" text="Count workouts and how much you move at work." />
          <OptionList options={ACTIVITY_OPTIONS} value={activity} onChange={setActivity} />
        </>
      );
      footer = <Button title="Continue" onPress={next} disabled={!activity} />;
      break;

    case 'goal':
      body = (
        <>
          <Heading title="What's your goal?" text="You can change this any time in Settings." />
          <OptionList
            options={GOAL_OPTIONS}
            value={goal}
            onChange={(g) => {
              setGoal(g);
              setKcalOverride(null);
            }}
          />
        </>
      );
      footer = <Button title="See my goals" onPress={next} disabled={!goal} />;
      break;

    case 'review': {
      const g = goals!;
      const adjust = (d: number) => setKcalOverride(Math.max(1000, Math.min(5000, g.calories + d)));
      body = (
        <>
          <Heading title="Your daily goals" text="A starting point based on your answers. Nudge the calories if you like." />
          <Card style={{ alignItems: 'center', paddingVertical: space.xl }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
              <RoundButton icon="remove" label="50 fewer calories" onPress={() => adjust(-50)} />
              <ProgressRing progress={1} size={168} stroke={12}>
                <Text style={[font.number, { color: t.text, fontSize: 34 }]}>{g.calories.toLocaleString()}</Text>
                <Text style={[font.footnote, { color: t.muted }]}>kcal a day</Text>
              </ProgressRing>
              <RoundButton icon="add" label="50 more calories" onPress={() => adjust(50)} />
            </View>
            <View style={styles.macros}>
              <Macro label="Protein" value={g.protein} color={t.protein} />
              <Macro label="Carbs" value={g.carbs} color={t.carbs} />
              <Macro label="Fat" value={g.fat} color={t.fat} />
              <Macro label="Fiber" value={g.fiber} color={t.fiber} />
            </View>
          </Card>
          <Text style={[font.footnote, { color: t.muted, lineHeight: 18, marginTop: space.sm }]}>
            Estimated with the Mifflin-St Jeor equation. This is general guidance, not medical advice.
          </Text>
        </>
      );
      footer = <Button title="Looks good" onPress={next} />;
      break;
    }

    case 'ai':
      body = (
        <>
          <Heading
            title="Turn on photo recognition"
            text="FoodWatch sends meal photos to Claude to recognize the food. Paste an Anthropic API key to turn it on. It's stored in the iPhone keychain."
          />
          <TextInput
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="sk-ant-…"
            placeholderTextColor={t.faint}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            style={[styles.input, { color: t.text, backgroundColor: t.card, borderColor: t.border }]}
            accessibilityLabel="Anthropic API key"
          />
          <Pressable onPress={() => Linking.openURL('https://console.anthropic.com/settings/keys')} hitSlop={8}>
            <Text style={{ color: t.accent, fontWeight: '600', marginTop: space.md }}>Get a key at console.anthropic.com</Text>
          </Pressable>
        </>
      );
      footer = (
        <>
          <Button title="Start tracking" onPress={() => finish(true)} loading={saving} />
          <Button title="I'll do this later" variant="ghost" onPress={() => finish(false)} disabled={saving} style={{ marginTop: space.xs }} />
        </>
      );
      break;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top', 'bottom']}>
      {step !== 'welcome' ? (
        <View style={styles.topBar}>
          <Pressable onPress={back} hitSlop={12} accessibilityLabel="Back" style={{ width: 32 }}>
            <Ionicons name="chevron-back" size={26} color={t.text} />
          </Pressable>
          <View style={styles.dots} accessibilityLabel={`Step ${index} of ${STEPS.length - 1}`}>
            {STEPS.slice(1).map((s, i) => (
              <View key={s} style={[styles.dot, { backgroundColor: i < index ? t.accent : t.track }]} />
            ))}
          </View>
          <View style={{ width: 32 }} />
        </View>
      ) : null}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          {body}
        </ScrollView>
        <View style={styles.footer}>{footer}</View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Heading({ title, text }: { title: string; text: string }) {
  const t = useTheme();
  return (
    <View style={{ marginBottom: space.xl }}>
      <Text style={[font.title, { color: t.text, fontSize: 28 }]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[font.body, { color: t.muted, marginTop: space.sm, lineHeight: 22 }]}>{text}</Text>
    </View>
  );
}

function Feature({ icon, title, text }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
      <View style={[styles.featureIcon, { backgroundColor: t.accentSoft }]}>
        <Ionicons name={icon} size={22} color={t.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[font.headline, { color: t.text }]}>{title}</Text>
        <Text style={[font.footnote, { color: t.muted, marginTop: 2, lineHeight: 18 }]}>{text}</Text>
      </View>
    </View>
  );
}

function Macro({ label, value, color }: { label: string; value: number; color: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <View style={[styles.swatch, { backgroundColor: color }]} />
      <Text style={[font.headline, { color: t.text, fontVariant: ['tabular-nums'] }]}>{Math.round(value)} g</Text>
      <Text style={[font.caption, { color: t.muted }]}>{label}</Text>
    </View>
  );
}

function RoundButton({ icon, label, onPress }: { icon: 'add' | 'remove'; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.round, { backgroundColor: pressed ? t.pressed : t.track }]}
    >
      <Ionicons name={icon} size={22} color={t.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.sm },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 28, height: 4, borderRadius: 2 },
  content: { padding: space.xl, paddingTop: space.lg, flexGrow: 1 },
  footer: { paddingHorizontal: space.xl, paddingBottom: space.md, paddingTop: space.sm },
  hero: { width: 112, height: 112, borderRadius: 26 },
  featureIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, fontWeight: '600', marginTop: space.lg, marginBottom: 6 },
  macros: { flexDirection: 'row', marginTop: space.xl, alignSelf: 'stretch' },
  swatch: { width: 10, height: 10, borderRadius: 5, marginBottom: 6 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 14, fontSize: 16 },
});
