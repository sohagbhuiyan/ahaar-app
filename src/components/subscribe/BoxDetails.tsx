import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { AllergenLine } from "@/components/shared/AllergenLine";
import { FoodImage } from "@/components/shared/FoodImage";
import { Button, Sheet } from "@/components/ui";
import type { MealBox } from "@/lib/api/types/builder";
import { allergenLabelKey, foodIcon, humanise } from "@/lib/constants/diet";

export interface OpenBox {
  box: Pick<
    MealBox,
    | "id"
    | "name"
    | "description"
    | "image_url"
    | "items"
    | "allergens"
    | "allergens_declared"
  >;
  /** "Tuesday 24 December · Lunch", when the box belongs to a day. */
  when?: string;
  selected?: boolean;
  /** Given while choosing: the box can be taken from here. */
  onChoose?: () => void;
}

/** One meal box opened: each dish with its picture, how many, and the foods in it. */
export function BoxDetails({
  open,
  onClose,
}: {
  open: OpenBox | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const box = open?.box;

  return (
    <Sheet
      open={open !== null}
      onClose={onClose}
      title={box?.name}
      description={open?.when}
      scrollBar
      footer={
        open?.onChoose ? (
          <Button
            testID="choose-from-details"
            label={t(
              open.selected ? "builder.inside.chosen" : "builder.inside.choose",
            )}
            variant={open.selected ? "outline" : "primary"}
            size="lg"
            onPress={() => {
              if (!open.selected) open.onChoose?.();
              onClose();
            }}
          />
        ) : undefined
      }
    >
      {box ? (
        <View testID="box-details" className="pb-2">
          <FoodImage
            uri={box.image_url}
            glyph="🍱"
            glyphSize="lg"
            className="h-36 w-44 self-center rounded-2xl"
          />
          <Text className="mt-3 text-sm leading-5 text-text-secondary">
            {box.description ||
              t("builder.inside.count", { count: box.items.length })}
          </Text>
          {box.items.map((dish) => (
            <View
              key={dish.menu_item_id}
              className="mt-3 flex-row items-center gap-3 border-t border-border pt-3"
            >
              <FoodImage
                uri={dish.image_url}
                className="h-12 w-12 rounded-xl"
              />
              <View className="flex-1">
                <Text className="text-base font-bold text-text-primary">
                  {dish.name}
                </Text>
                {dish.allergens.length > 0 ? (
                  <View className="mt-1 flex-row flex-wrap gap-1">
                    {dish.allergens.map((tag) => (
                      <View
                        key={tag}
                        className="rounded-full border border-border px-2 py-0.5"
                      >
                        <Text className="text-xs text-text-secondary">
                          {`${foodIcon(tag)} ${t(allergenLabelKey(tag), { defaultValue: humanise(tag) })}`.trim()}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
              <View className="rounded-full bg-brand-50 px-2.5 py-1">
                <Text className="text-sm font-bold text-brand-700">
                  × {dish.quantity}
                </Text>
              </View>
            </View>
          ))}
          {!box.allergens_declared || box.allergens.length === 0 ? (
            <AllergenLine
              allergens={box.allergens}
              declared={box.allergens_declared}
              className="mt-3"
            />
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}
