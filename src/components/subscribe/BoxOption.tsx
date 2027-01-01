import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";

import { FoodImage } from "@/components/shared/FoodImage";
import { Button, PressableScale } from "@/components/ui";
import type { MealBox } from "@/lib/api/types/builder";
import { cn } from "@/lib/utils";

interface Props {
  box: MealBox;
  selected: boolean;
  onPress: () => void;
  /** Opens the box: its dishes with pictures. */
  onDetails: () => void;
  testID?: string;
}

/** One meal box to choose, with every dish in it. */
export function BoxOption({
  box,
  selected,
  onPress,
  onDetails,
  testID,
}: Props) {
  const { t } = useTranslation();
  return (
    <View className="w-60">
      <PressableScale
        selected={selected}
        testID={testID}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={`${box.name}: ${box.items.map((i) => i.name).join(", ")}`}
        onPress={onPress}
        className="w-60"
        // On the plain inner view: an animated one can keep the old frame.
        contentClassName={cn(
          "overflow-hidden rounded-3xl border-2",
          selected
            ? "border-brand-500 bg-brand-50"
            : "border-border bg-surface",
        )}
      >
        <FoodImage uri={box.image_url} glyph="🍱" className="h-24 w-full" />

        <View className="p-3">
          <Text
            numberOfLines={2}
            className="text-base font-bold text-text-primary"
          >
            {box.name}
          </Text>
          <DishList items={box.items} className="mt-0.5" />
          {/* <AllergenLine
            allergens={box.allergens}
            declared={box.allergens_declared}
            className="mt-2"
          /> */}
          {selected ? (
            <Animated.View
              entering={ZoomIn.duration(180)}
              className="mt-1 min-h-9 items-center justify-center rounded-xl border-2 border-brand-500 bg-brand-500 px-2"
            >
              <Text className="text-sm font-bold text-text-inverse">
                ✓ {t("builder.boxes.yours")}
              </Text>
            </Animated.View>
          ) : (
            <View className="mt-1 min-h-9 items-center justify-center rounded-xl border-2 border-border bg-surface px-2">
              <Text className="text-sm font-bold text-brand-700">
                {t("builder.inside.choose")}
              </Text>
            </View>
          )}
        </View>
      </PressableScale>
      {/* Beside the choice, not inside it: a screen reader reaches both. */}
      <Button
        testID={testID ? `${testID}-inside` : undefined}
        label={t("builder.inside.open")}
        accessibilityLabel={t("builder.inside.openLabel", { box: box.name })}
        variant="ghost"
        size="sm"
        onPress={onDetails}
      />
    </View>
  );
}

/** Every dish of a box, one per line. */
export function DishList({
  items,
  className,
}: {
  items: { name: string; quantity: number }[];
  className?: string;
}) {
  return (
    <View className={cn("gap-0.5", className)}>
      {items.map((item, index) => (
        <Text key={index} className="text-xs leading-5 text-text-secondary">
          {"•  "}
          {item.quantity > 1 ? `${item.quantity} × ` : ""}
          {item.name}
        </Text>
      ))}
    </View>
  );
}
