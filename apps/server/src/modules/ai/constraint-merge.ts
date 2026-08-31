import type {
  CreateTripInput,
  DietaryRestriction,
  MobilityPreference,
  ParsedConstraints,
  PoiCategory,
  TransportPreference,
  TravelPace,
  UserPreference
} from '@travel-miniapp/schemas';

export interface MergedTripConstraints {
  destination: string;
  startDate: string;
  endDate: string;
  peopleCount: number;
  departureCity?: string;
  budget?: number;
  preferences: UserPreference[];
  pace: TravelPace;
  transportPreference: TransportPreference;
  avoidCategories: PoiCategory[];
  dietaryRestrictions: DietaryRestriction[];
  mobility?: MobilityPreference;
  dailyStartTime?: string;
  dailyEndTime?: string;
  isElderlyOrChild: boolean;
  specialNotes: string[];
}

export function mergeTripConstraints(
  formInput: CreateTripInput,
  parsedConstraints?: ParsedConstraints | null
): MergedTripConstraints {
  const parsed = parsedConstraints ?? {
    avoidCategories: [],
    dietaryRestrictions: [],
    preferredInterests: [],
    specialNotes: []
  };

  // 1. Preferences: merge form preferences with parsed soft interests without duplicates
  const preferenceSet = new Set<UserPreference>(formInput.preferences);
  for (const interest of parsed.preferredInterests || []) {
    preferenceSet.add(interest);
  }
  const mergedPreferences = Array.from(preferenceSet);

  // 2. Pace determination:
  // Form input is primary. If elderly/child/less_walking is detected, intensive pace is tightened to normal/relaxed.
  let pace: TravelPace = formInput.pace;
  const isElderlyOrChild =
    formInput.preferences.includes('family') ||
    parsed.preferredInterests?.includes('family') ||
    parsed.mobility === 'elderly_friendly' ||
    parsed.mobility === 'child_friendly';

  if ((isElderlyOrChild || parsed.mobility === 'less_walking') && pace === 'intensive') {
    // Tighten intensive pace when elderly/child or less walking constraint is present
    pace = 'normal';
  }

  // 3. Avoid categories & dietary restrictions
  const avoidCategories = Array.from(new Set(parsed.avoidCategories || []));
  const dietaryRestrictions = Array.from(new Set(parsed.dietaryRestrictions || []));

  return {
    // Hard constraints from form (strictly non-overridable by text)
    destination: formInput.destination,
    startDate: formInput.startDate,
    endDate: formInput.endDate,
    peopleCount: formInput.peopleCount,
    departureCity: formInput.departureCity,
    budget: formInput.budget,
    transportPreference: formInput.transportPreference,

    // Merged & derived constraints
    preferences: mergedPreferences,
    pace,
    avoidCategories,
    dietaryRestrictions,
    mobility: parsed.mobility,
    dailyStartTime: parsed.dailyStartTime,
    dailyEndTime: parsed.dailyEndTime,
    isElderlyOrChild,
    specialNotes: parsed.specialNotes || []
  };
}

