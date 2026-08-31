import { Text, View } from '@tarojs/components';
import { USER_PREFERENCES, type UserPreference } from '@travel-miniapp/schemas';
import './index.scss';

export interface PreferenceSelectorProps {
  value: UserPreference[];
  onChange: (value: UserPreference[]) => void;
}

export const PREFERENCE_LABELS: Record<UserPreference, string> = {
  food: '美食探索',
  culture: '人文艺术',
  nature: '自然风光',
  history: '名胜古迹',
  family: '亲子休闲',
  shopping: '特色购物',
  nightlife: '夜市生活',
  photography: '拍照打卡',
  relaxation: '慢调度假'
};

export function PreferenceSelector({ value, onChange }: PreferenceSelectorProps) {
  const togglePreference = (pref: UserPreference) => {
    if (value.includes(pref)) {
      onChange(value.filter((p) => p !== pref));
    } else {
      onChange([...value, pref]);
    }
  };

  return (
    <View className="preference-selector">
      {USER_PREFERENCES.map((pref) => {
        const isSelected = value.includes(pref);
        return (
          <View
            key={pref}
            className={`preference-tag ${isSelected ? 'preference-tag--selected' : ''}`}
            onClick={() => togglePreference(pref)}
          >
            <Text className="preference-tag__text">{PREFERENCE_LABELS[pref]}</Text>
          </View>
        );
      })}
    </View>
  );
}

