import { Controller, useWatch, type Control, type FieldValues, type UseFormSetValue } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { canonicalCity } from '@/lib/location/countries';
import { districtKey } from '@/lib/location/districts';
import { useCities, useDistricts } from '@/lib/query/hooks/useLocations';

import { PlaceSelect, type PlaceOption } from './PlaceSelect';

/** The listed place meant by an id, else by either name. */
function findPlace<T extends PlaceOption>(list: readonly T[], name: string, id?: number | null): T | undefined {
  const byId = id ? list.find((item) => item.id === id) : undefined;
  if (byId) return byId;
  const key = districtKey(name);
  if (!key) return undefined;
  return list.find((item) => districtKey(item.name_en) === key || districtKey(item.name_ar) === key);
}

interface Props<T extends FieldValues> {
  control: Control<T>;
  setValue: UseFormSetValue<T>;
  /** Only while the sheet is open. */
  active: boolean;
  cityLabel: string;
  areaLabel: string;
  /** The plain text inputs, used where there is no list to pick from. */
  cityInput: React.ReactNode;
  areaInput: React.ReactNode;
}

/**
 * City, then district, each picked from Ahaar's list with a search box. Falls
 * back to typing when the list cannot be had or a city has no districts in it.
 */
export function CityDistrictFields<T extends FieldValues>(props: Props<T>) {
  const { active, cityLabel, areaLabel, cityInput, areaInput } = props;
  // The form is generic here: only its city, area, district and country are touched.
  const control = props.control as unknown as Control<FieldValues>;
  const setValue = props.setValue as unknown as UseFormSetValue<FieldValues>;
  const { t, i18n } = useTranslation();
  const [country, city, area, districtId] = useWatch({
    control,
    name: ['country', 'city', 'area', 'district_id'],
  }) as unknown as [string, string, string, number | null];

  const cities = useCities(country, active);
  const list = Array.isArray(cities.data) ? cities.data : [];
  const chosenCity = findPlace(list, canonicalCity(city));

  const districts = useDistricts(chosenCity && chosenCity.districts_count > 0 ? chosenCity.id : undefined);
  const districtList = chosenCity && Array.isArray(districts.data) ? districts.data : [];
  const chosenDistrict = findPlace(districtList, area ?? '', districtId);

  const unavailable =
    chosenCity && !chosenCity.served ? chosenCity : chosenDistrict && !chosenDistrict.served ? chosenDistrict : null;

  return (
    <View className="gap-4">
      {list.length === 0 ? (
        cityInput
      ) : (
        <Controller
          control={control}
          name="city"
          render={({ fieldState }) => (
            <PlaceSelect
              testID="address-city"
              label={cityLabel}
              value={city}
              placeholder={t('location.form.chooseCity')}
              options={list}
              selectedId={chosenCity?.id}
              error={fieldState.error?.message ? t(fieldState.error.message) : undefined}
              onSelect={(next) => {
                setValue('city', next.name_en);
                setValue('area', '');
                setValue('district_id', null);
              }}
            />
          )}
        />
      )}

      {districtList.length === 0 ? (
        areaInput
      ) : (
        <Controller
          control={control}
          name="area"
          render={({ fieldState }) => (
            <PlaceSelect
              testID="address-district"
              label={areaLabel}
              value={area}
              placeholder={t('location.form.chooseDistrict')}
              options={districtList}
              selectedId={chosenDistrict?.id}
              // The server's own words arrive already translated.
              error={fieldState.error?.message}
              onSelect={(next) => {
                setValue('area', next.name_en);
                setValue('district_id', next.id);
              }}
            />
          )}
        />
      )}

      {unavailable ? (
        <View testID="address-unavailable" accessibilityRole="alert" className="rounded-2xl bg-warning-soft px-3 py-2.5">
          <Text className="text-xs text-text-primary">
            {t('location.form.unavailableIn', {
              place: i18n.language === 'ar' && unavailable.name_ar ? unavailable.name_ar : unavailable.name_en,
            })}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
