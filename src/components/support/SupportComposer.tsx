import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { toast } from 'sonner-native';

import type { SupportDraft, SupportPhoto } from '@/lib/api/types/support';
import { useKeyboardOpen } from '@/lib/hooks/useKeyboardOpen';
import { uuidV4 } from '@/lib/id';
import { addPhotos, canSendDraft, toSupportPhoto } from '@/lib/support';
import { colors } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface Props {
  /** Resolves when sent; rejects to keep the draft (and its client_id) for a retry. */
  onSend: (draft: SupportDraft) => Promise<unknown>;
  maxFiles: number;
  maxKilobytes: number;
  maxLength: number;
  placeholder?: string;
  /** Pinned under a thread (border + safe-area padding) or inline in a form. */
  docked?: boolean;
}

/**
 * Text and up to three photos from the library (no camera permission). The
 * server re-encodes every photo, so nothing here strips metadata: this only
 * pre-checks type, size and count.
 */
export function SupportComposer({ onSend, maxFiles, maxKilobytes, maxLength, placeholder, docked = true }: Props) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<SupportPhoto[]>([]);
  const [sending, setSending] = useState(false);
  const clientId = useRef(uuidV4());
  const sendable = !sending && canSendDraft(body, photos, maxLength);

  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, maxFiles - photos.length),
      quality: 0.8,
      exif: false,
      // iOS hands over a JPEG instead of HEIC when it can.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled) return;
    const picked = result.assets.map((asset, i) => toSupportPhoto(asset, photos.length + i));
    const next = addPhotos(photos, picked, { maxFiles, maxKilobytes });
    setPhotos(next.photos);
    if (next.refused) {
      toast.error(t(`support.composer.refused.${next.refused}`, { max: maxFiles, mb: Math.round(maxKilobytes / 1024) }));
    }
  };

  const send = async () => {
    if (!sendable) return;
    setSending(true);
    try {
      await onSend({ body, photos, clientId: clientId.current });
      setBody('');
      setPhotos([]);
      clientId.current = uuidV4();
    } catch {
      // The screen said why; the draft stays for a retry with the same client_id.
    } finally {
      setSending(false);
    }
  };

  return (
    <View
      testID="support-composer"
      className={cn(docked && 'border-t border-border bg-surface pt-2')}
      style={docked ? { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + 8 } : undefined}
    >
      {photos.length > 0 ? (
        <View className={cn('mb-2 flex-row gap-2', docked && 'px-4')} testID="support-photos">
          {photos.map((photo, i) => (
            <View key={`${photo.uri}-${i}`}>
              <Image source={{ uri: photo.uri }} contentFit="cover" style={{ width: 64, height: 64, borderRadius: 10 }} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('support.composer.removePhoto')}
                hitSlop={8}
                onPress={() => setPhotos(photos.filter((_, j) => j !== i))}
                className="absolute -end-1.5 -top-1.5 h-6 w-6 items-center justify-center rounded-full bg-text-primary"
              >
                <Text className="text-xs font-bold text-text-inverse">×</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      <View className={cn('flex-row items-end gap-2', docked && 'px-4')}>
        <Pressable
          testID="support-add-photo"
          accessibilityRole="button"
          accessibilityLabel={t('support.composer.addPhoto', { count: photos.length, max: maxFiles })}
          disabled={sending || photos.length >= maxFiles}
          onPress={() => void pick()}
          className={cn(
            'h-12 w-12 items-center justify-center rounded-full border border-border',
            photos.length >= maxFiles ? 'bg-surface-muted' : 'bg-surface active:opacity-70',
          )}
        >
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
            <Path
              d="M4 7h3l2-2h6l2 2h3v12H4V7z M12 10.5a3 3 0 100 6 3 3 0 000-6z"
              stroke={photos.length >= maxFiles ? colors.text.muted : colors.text.primary}
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
          </Svg>
        </Pressable>
        <TextInput
          testID="support-input"
          value={body}
          onChangeText={setBody}
          editable={!sending}
          placeholder={placeholder ?? t('support.composer.placeholder')}
          placeholderTextColor={colors.text.muted}
          accessibilityLabel={t('support.composer.inputA11y')}
          multiline
          maxLength={maxLength}
          className="max-h-32 min-h-12 flex-1 rounded-2xl border border-border bg-surface px-4 py-3 text-base text-text-primary"
        />
        <Pressable
          testID="support-send"
          accessibilityRole="button"
          accessibilityLabel={t('support.composer.send')}
          accessibilityState={{ disabled: !sendable, busy: sending }}
          disabled={!sendable}
          onPress={() => void send()}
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
      {sending ? (
        <Text className={cn('mt-1 text-[11px] text-text-muted', docked && 'px-5')}>{t('support.composer.sending')}</Text>
      ) : null}
    </View>
  );
}
