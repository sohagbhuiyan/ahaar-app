import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import type { ChatTemplate } from '@/lib/api/types/chat';
import { sendableText, shouldShowCounter } from '@/lib/chat/thread';
import { useKeyboardOpen } from '@/lib/hooks/useKeyboardOpen';
import { colors } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onTemplate: (template: ChatTemplate) => void;
  templates: ChatTemplate[];
  /** False in a read-only / closed thread: the field stays, disabled, with a reason. */
  canSend: boolean;
  maxLength: number;
}

/**
 * Quick replies (one tap sends) over the text field and its send button.
 * Pinned under the thread; the screen's KeyboardAvoidingView keeps it above
 * the keyboard, and the home-indicator inset is dropped while typing.
 */
export function ChatComposer({ value, onChangeText, onSend, onTemplate, templates, canSend, maxLength }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const sendable = canSend && sendableText(value, maxLength) !== null;

  return (
    <View
      testID="chat-composer"
      className="border-t border-border bg-surface pt-2"
      style={{ paddingBottom: (keyboardOpen ? 0 : insets.bottom) + 8 }}
    >
      {canSend && templates.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          accessibilityLabel={t('chat.quickReplies')}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 8 }}
        >
          {templates.map((template) => (
            <Pressable
              key={template.code}
              testID={`chat-template-${template.code}`}
              accessibilityRole="button"
              onPress={() => onTemplate(template)}
              className="rounded-full border border-brand-200 bg-brand-50 px-3.5 py-2 active:opacity-70"
            >
              <Text className="text-sm font-semibold text-brand-700">{template.text}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View className="flex-row items-end gap-2 px-4">
        <TextInput
          testID="chat-input"
          value={value}
          onChangeText={onChangeText}
          editable={canSend}
          placeholder={canSend ? t('chat.composer.placeholder') : t('chat.composer.disabled')}
          placeholderTextColor={colors.text.muted}
          accessibilityLabel={t('chat.composer.inputA11y')}
          accessibilityState={{ disabled: !canSend }}
          multiline
          maxLength={maxLength}
          className={cn(
            'max-h-28 min-h-12 flex-1 rounded-2xl border border-border px-4 py-3 text-base text-text-primary',
            canSend ? 'bg-surface' : 'bg-surface-muted',
          )}
        />
        <Pressable
          testID="chat-send"
          accessibilityRole="button"
          accessibilityLabel={t('chat.composer.sendA11y')}
          accessibilityState={{ disabled: !sendable }}
          disabled={!sendable}
          onPress={onSend}
          className={cn(
            'h-12 w-12 items-center justify-center rounded-full',
            sendable ? 'bg-brand-500 active:bg-brand-600' : 'bg-surface-muted',
          )}
        >
          <Svg
            width={20}
            height={20}
            viewBox="0 0 24 24"
            fill="none"
            // Points the way text runs: left in RTL.
            style={{ transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] }}
          >
            <Path
              d="M4 12h15M13 6l6 6-6 6"
              stroke={sendable ? colors.text.inverse : colors.text.muted}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
      </View>

      {canSend && shouldShowCounter(value.length, maxLength) ? (
        <Text
          testID="chat-counter"
          className={cn(
            // self-end: the end side in either direction.
            'mt-1 self-end px-5 text-[11px]',
            value.length >= maxLength ? 'font-bold text-danger' : 'text-text-muted',
          )}
        >
          {t('chat.composer.counter', { count: value.length, max: maxLength })}
        </Text>
      ) : null}
    </View>
  );
}
