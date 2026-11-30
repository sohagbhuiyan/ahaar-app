import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { forwardRef, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Modal, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toLatinDigits } from '@/lib/location/countries';
import {
  DEFAULT_PHONE_COUNTRY,
  PHONE_COUNTRIES,
  normalizePhone,
  phoneCountryByIso,
  phoneCountryName,
  splitPhone,
  type PhoneCountry,
} from '@/lib/phone';
import { colors } from '@/lib/theme';
import { cn } from '@/lib/utils';

import { useSheet } from './sheetContext';

type Props = Omit<TextInputProps, 'value' | 'onChangeText' | 'keyboardType' | 'placeholder'> & {
  /** E.164 (`+966512345678`), a legacy stored value, or '' — prefilled via `splitPhone`. */
  value: string | null | undefined;
  /**
   * The E.164 number once it is valid for the chosen country; while it is not,
   * `+<dial><what was typed>` so the screen's `normalizePhone(value) !== null`
   * check fails with its own message. '' when the number field is empty.
   */
  onChangeText: (value: string) => void;
  label?: string;
  /** Validation message. Its presence also drives the error styling. */
  error?: string;
  hint?: string;
  containerClassName?: string;
};

/** What the field reports for a country + typed national number. */
function combine(country: PhoneCountry, national: string): string {
  const typed = national.trim();
  if (!typed) return '';
  const e164 = normalizePhone(typed, country.dial);
  if (e164) return e164;
  // A pasted international number keeps its own code; anything else is
  // reported against the chosen country, leading zeros stripped.
  if (typed.startsWith('+') || typed.startsWith('00')) return typed;
  return `+${country.dial}${typed.replace(/[\s\-().]/g, '').replace(/^0+/, '')}`;
}

function matches(country: PhoneCountry, query: string, language: string): boolean {
  const q = toLatinDigits(query).trim().toLowerCase().replace(/^\+/, '');
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return (
    phoneCountryName(country, language).toLowerCase().includes(q) ||
    country.name.en.toLowerCase().includes(q) ||
    country.iso.toLowerCase() === q ||
    (digits !== '' && digits === q && country.dial.startsWith(digits))
  );
}

/**
 * Phone field: a country-code button (flag + `+966`, Saudi Arabia by default)
 * that opens a searchable list, and the national number beside it.
 *
 * The value in and out is E.164 — the app's phone contract (`lib/phone.ts`).
 * The country + number row always reads left to right, Arabic included; the
 * label, hint and error follow the app direction like every other `Input`.
 */
export const PhoneInput = forwardRef<TextInput, Props>(function PhoneInput(
  { value, onChangeText, label, error, hint, containerClassName, editable = true, onFocus, onBlur, testID, ...rest },
  ref,
) {
  const { t, i18n } = useTranslation();
  const sheet = useSheet();
  const containerRef = useRef<View>(null);
  const Field = (sheet ? BottomSheetTextInput : TextInput) as typeof TextInput;

  const [initial] = useState(() => splitPhone(value));
  const [country, setCountry] = useState<PhoneCountry>(
    () => phoneCountryByIso(initial.iso) ?? DEFAULT_PHONE_COUNTRY,
  );
  const [national, setNational] = useState(initial.national);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  // The value this field last showed or reported. A different `value` arriving
  // from outside (the profile loading, a form reset) is a new number to show;
  // our own reports come back equal and change nothing.
  const [synced, setSynced] = useState(value ?? '');
  const incoming = value ?? '';
  if (incoming !== synced) {
    setSynced(incoming);
    const split = splitPhone(incoming);
    const next = phoneCountryByIso(split.iso) ?? DEFAULT_PHONE_COUNTRY;
    if (next !== country) setCountry(next);
    if (split.national !== national) setNational(split.national);
  }

  const emit = (nextCountry: PhoneCountry, nextNational: string) => {
    const out = combine(nextCountry, nextNational);
    setSynced(out);
    onChangeText(out);
  };

  const handleText = (text: string) => {
    const typed = toLatinDigits(text);
    const trimmed = typed.trim();
    // A pasted "+971…" moves the picker to that country.
    if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
      const e164 = normalizePhone(trimmed);
      const split = e164 ? splitPhone(e164) : null;
      const pasted = split ? phoneCountryByIso(split.iso) : undefined;
      if (split && pasted) {
        setCountry(pasted);
        setNational(split.national);
        emit(pasted, split.national);
        return;
      }
    }
    setNational(typed);
    emit(country, typed);
  };

  const choose = (next: PhoneCountry) => {
    setPickerOpen(false);
    setQuery('');
    setCountry(next);
    emit(next, national);
  };

  const language = i18n.language;
  const results = useMemo(
    () => PHONE_COUNTRIES.filter((c) => matches(c, query, language)),
    [query, language],
  );

  const hasError = Boolean(error);
  const countryName = phoneCountryName(country, language);

  return (
    <View ref={containerRef} className={cn('gap-1.5', containerClassName)}>
      {label ? <Text className="text-sm font-semibold text-text-primary">{label}</Text> : null}

      {/* Pinned LTR: "+966 512345678" must never read backwards in Arabic. */}
      <View
        style={{ direction: 'ltr', flexDirection: 'row' }}
        className={cn(
          'items-center gap-2 rounded-2xl border bg-surface pl-2 pr-4',
          hasError ? 'border-danger' : 'border-border',
          !editable && 'bg-surface-muted opacity-70',
        )}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ui.phone.countryButton', { country: countryName, dial: country.dial })}
          accessibilityState={{ disabled: !editable }}
          disabled={!editable}
          onPress={() => setPickerOpen(true)}
          hitSlop={6}
          testID={testID ? `${testID}-country` : undefined}
          style={{ direction: 'ltr', flexDirection: 'row' }}
          className="items-center gap-1.5 rounded-xl px-2 py-2 active:bg-surface-muted"
        >
          <Text style={{ fontSize: 20 }}>{country.flag}</Text>
          <Text style={{ writingDirection: 'ltr' }} className="text-base font-semibold text-text-primary">
            +{country.dial}
          </Text>
          <Text className="text-xs text-text-muted">▾</Text>
        </Pressable>

        <View className="h-6 w-px bg-border" />

        <Field
          ref={ref}
          editable={editable}
          value={national}
          onChangeText={handleText}
          placeholder={country.example}
          placeholderTextColor={colors.text.muted}
          accessibilityLabel={label}
          accessibilityState={{ disabled: !editable }}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          testID={testID}
          style={{ writingDirection: 'ltr', textAlign: 'left' }}
          className="flex-1 py-3.5 text-base text-text-primary"
          {...rest}
          onFocus={(event) => {
            if (sheet && containerRef.current) sheet.onFieldFocus(containerRef.current);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            if (sheet && containerRef.current) sheet.onFieldBlur(containerRef.current);
            onBlur?.(event);
          }}
        />
      </View>

      {error ? (
        <Text className="text-xs font-medium text-danger">{error}</Text>
      ) : hint ? (
        <Text className="text-xs text-text-muted">{hint}</Text>
      ) : null}

      <Modal
        visible={pickerOpen}
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
        statusBarTranslucent
      >
        <SafeAreaView className="flex-1 bg-surface">
          <View className="flex-row items-center justify-between px-5 pb-3 pt-2">
            <Text className="text-lg font-bold text-text-primary">{t('ui.phone.pickerTitle')}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.actions.close')}
              onPress={() => setPickerOpen(false)}
              hitSlop={10}
              className="h-9 w-9 items-center justify-center rounded-full active:bg-surface-muted"
            >
              <Text className="text-lg text-text-secondary">✕</Text>
            </Pressable>
          </View>

          <View className="px-5 pb-3">
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('ui.phone.searchPlaceholder')}
              placeholderTextColor={colors.text.muted}
              accessibilityLabel={t('ui.phone.searchLabel')}
              autoCorrect={false}
              autoCapitalize="none"
              testID={testID ? `${testID}-search` : undefined}
              className="rounded-2xl border border-border bg-surface px-4 py-3 text-base text-text-primary"
            />
          </View>

          <FlatList
            data={results}
            keyExtractor={(c) => c.iso}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text className="px-5 py-6 text-center text-sm text-text-muted">{t('ui.phone.noResults')}</Text>
            }
            renderItem={({ item }) => {
              const selected = item.iso === country.iso;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${phoneCountryName(item, language)} +${item.dial}`}
                  onPress={() => choose(item)}
                  className={cn(
                    'flex-row items-center gap-3 px-5 py-3.5 active:bg-surface-muted',
                    selected && 'bg-brand-50',
                  )}
                >
                  <Text style={{ fontSize: 22 }}>{item.flag}</Text>
                  <Text className="flex-1 text-base text-text-primary">{phoneCountryName(item, language)}</Text>
                  <Text style={{ writingDirection: 'ltr' }} className="text-base font-semibold text-text-secondary">
                    +{item.dial}
                  </Text>
                </Pressable>
              );
            }}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
});
