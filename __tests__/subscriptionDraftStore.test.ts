import AsyncStorage from '@react-native-async-storage/async-storage';

import { useCartStore } from '@/lib/store';

const KEY = 'ahaar.cart';
const plan = { kind: 'plan', planId: 4, name: 'Trial', days: 3 } as const;
const store = () => useCartStore.getState();

describe('the subscription draft', () => {
  beforeEach(() => store().clear());

  it('comes back complete after the app was closed', async () => {
    store().answer({ allergies: ['fish'], slotIds: [1, 2], days: 12, type: 'premium' });
    store().setStep('results');
    store().choosePlan({ kind: 'custom' });
    store().setDates(['2026-12-24']);
    store().setChoices({ '1:1': 10 });
    store().setBuilderStep('review');
    store().setAddress(7);
    store().setMealAddress(2, 8);
    const saved = (await AsyncStorage.getItem(KEY))!;
    const { draftId } = store();

    store().clear();
    expect(store().source).toBeNull();
    await AsyncStorage.setItem(KEY, saved);
    await useCartStore.persist.rehydrate();

    expect(store()).toMatchObject({
      answers: { allergies: ['fish'], slotIds: [1, 2], days: 12, type: 'premium' },
      step: 'results',
      source: { kind: 'custom' },
      dates: ['2026-12-24'],
      choices: { '1:1': 10 },
      builderStep: 'review',
      addressId: 7,
      mealAddresses: { 2: 8 },
      draftId,
    });
  });

  it('keeps only the address of a draft from an older app version', async () => {
    await AsyncStorage.setItem(
      KEY,
      JSON.stringify({ version: 1, state: { plan: { id: 3, price: 99 }, addressId: 7, startDate: '2026-12-01', addons: [] } }),
    );
    await useCartStore.persist.rehydrate();

    expect(store()).toMatchObject({ addressId: 7, source: null, dates: [], answers: { allergies: null } });
    expect(store()).not.toHaveProperty('plan');
  });

  it('keeps a draft from before weekday menus, but has its boxes chosen again', async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ version: 2, state: { source: plan, dates: ['2026-12-24'], choices: { '1:1': 10 }, addressId: 7 } }));
    await useCartStore.persist.rehydrate();
    expect(store()).toMatchObject({ source: plan, dates: ['2026-12-24'], choices: {}, addressId: 7 });
  });

  it('starts over for another plan and keeps going for the same one', () => {
    store().choosePlan(plan);
    store().setDates(['2026-12-24']);
    const { draftId } = store();

    store().choosePlan({ ...plan });
    expect(store()).toMatchObject({ dates: ['2026-12-24'], draftId });

    store().choosePlan({ ...plan, planId: 5 });
    expect(store().dates).toEqual([]);
    expect(store().draftId).not.toBe(draftId);
  });

  it('puts a meal back on the shared address', () => {
    store().setMealAddress(2, 8);
    store().setMealAddress(2, null);
    expect(store().mealAddresses).toEqual({});
  });

  it('returns to checkout once, and not hours later', () => {
    store().choosePlan(plan);
    expect(store().takeResume()).toBe(false);

    store().resumeAfterLogin();
    expect(store().takeResume()).toBe(true);
    expect(store().takeResume()).toBe(false);

    useCartStore.setState({ resumeAt: Date.now() - 3 * 60 * 60 * 1000 });
    expect(store().takeResume()).toBe(false);
  });
});
