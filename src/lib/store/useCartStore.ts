/**
 * The subscription draft — what the customer has chosen but not yet paid for:
 * the answers, the plan, the dates, the boxes and where each meal goes.
 *
 * Persisted to AsyncStorage so it survives signing in, registering, the e-mail
 * code, and an app kill halfway. Only choices are kept, never prices: what a
 * subscription costs is always the server's quote.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { uuidV4 } from '../id';
import {
  isSameSource,
  NO_ANSWERS,
  type Answers,
  type BoxChoices,
  type BuilderStep,
  type JourneyStep,
  type PlanSource,
} from '../subscriptionBuilder';

/** Signing in later than this is no longer "to finish the checkout". */
const RESUME_WINDOW_MS = 2 * 60 * 60 * 1000;

interface Draft {
  answers: Answers;
  /** Where the guided questions are. */
  step: JourneyStep;
  /** What is being bought; null until a plan (or "build your own") is picked. */
  source: PlanSource | null;
  builderStep: BuilderStep;
  /** Delivery dates, YYYY-MM-DD, sorted. */
  dates: string[];
  choices: BoxChoices;
  /** Null = the customer's current location. */
  addressId: number | null;
  /** Slot id → address, for meals that go somewhere else. */
  mealAddresses: Record<string, number>;
  /** Identifies this purchase; part of its idempotency key. */
  draftId: string;
  /** When the customer left checkout to sign in (epoch ms). */
  resumeAt: number | null;
}

interface CartState extends Draft {
  answer: (answers: Partial<Answers>) => void;
  setStep: (step: JourneyStep) => void;
  /** Start on a plan. Picking the same one again keeps its dates and boxes. */
  choosePlan: (source: PlanSource) => void;
  setBuilderStep: (step: BuilderStep) => void;
  setDates: (dates: string[]) => void;
  setChoices: (choices: BoxChoices) => void;
  setAddress: (addressId: number | null) => void;
  setMealAddress: (slotId: number, addressId: number | null) => void;
  /** Come back to checkout after signing in. */
  resumeAfterLogin: () => void;
  /** Whether to return to checkout now. True once. */
  takeResume: () => boolean;
  clear: () => void;
}

const emptyDraft = (): Draft => ({
  answers: NO_ANSWERS,
  step: 'allergies',
  source: null,
  builderStep: 'days',
  dates: [],
  choices: {},
  addressId: null,
  mealAddresses: {},
  draftId: uuidV4(),
  resumeAt: null,
});

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      ...emptyDraft(),

      answer: (answers) => set((state) => ({ answers: { ...state.answers, ...answers } })),
      setStep: (step) => set({ step }),

      choosePlan: (source) =>
        set((state) =>
          isSameSource(state.source, source)
            ? { source }
            : {
                source,
                builderStep: 'days',
                dates: [],
                choices: {},
                mealAddresses: {},
                draftId: uuidV4(),
              },
        ),

      setBuilderStep: (builderStep) => set({ builderStep }),
      setDates: (dates) => set({ dates }),
      setChoices: (choices) => set({ choices }),
      setAddress: (addressId) => set({ addressId }),

      setMealAddress: (slotId, addressId) =>
        set((state) => {
          const { [slotId]: _previous, ...rest } = state.mealAddresses;
          return { mealAddresses: addressId === null ? rest : { ...rest, [slotId]: addressId } };
        }),

      resumeAfterLogin: () => set({ resumeAt: Date.now() }),

      takeResume: () => {
        const { resumeAt, source } = get();
        if (resumeAt === null) return false;
        set({ resumeAt: null });
        return source !== null && Date.now() - resumeAt < RESUME_WINDOW_MS;
      },

      clear: () => set(emptyDraft()),
    }),
    {
      name: 'ahaar.cart',
      storage: createJSONStorage(() => AsyncStorage),
      // v2 holds answers, dates and boxes. An older draft was a plan with a
      // price and a start date, which cannot be bought as it was: only the
      // address still means the same.
      // v3 keeps a box per weekday; v2 had one per delivery day, so its boxes
      // are chosen again and the rest of the draft stays.
      version: 3,
      migrate: (persisted, version) => {
        if (version === 2) return { ...(persisted as CartState), choices: {} };
        const { addressId } = (persisted ?? {}) as { addressId?: unknown };
        return { addressId: typeof addressId === 'number' ? addressId : null } as CartState;
      },
    },
  ),
);
