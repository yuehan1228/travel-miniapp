import type {
  CreateTripInput,
  TravelPace,
  TransportPreference,
  UserPreference
} from '@travel-miniapp/schemas';

export interface TripFormData {
  destination: string;
  startDate: string;
  endDate: string;
  peopleCount: number;
  preferences: UserPreference[];
  pace: TravelPace;
  transportPreference: TransportPreference;
  departureCity: string;
  budget: string;
  additionalRequirements: string;
}

export interface ValidationResult {
  isValid: boolean;
  errors: Partial<Record<keyof TripFormData, string>>;
  dto?: CreateTripInput;
}

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultFormData(): TripFormData {
  const today = getTodayDateString();
  return {
    destination: '',
    startDate: today,
    endDate: today,
    peopleCount: 1,
    preferences: [],
    pace: 'normal',
    transportPreference: 'public_transit',
    departureCity: '',
    budget: '',
    additionalRequirements: ''
  };
}

export function validateTripForm(form: TripFormData, referenceToday?: string): ValidationResult {
  const errors: Partial<Record<keyof TripFormData, string>> = {};
  const today = referenceToday ?? getTodayDateString();

  const trimmedDest = form.destination.trim();
  if (!trimmedDest) {
    errors.destination = '请输入目的地';
  } else if (trimmedDest.length > 50) {
    errors.destination = '目的地不能超过50个字';
  }

  if (!form.startDate || !DATE_REGEX.test(form.startDate)) {
    errors.startDate = '请选择有效的出发日期';
  } else if (form.startDate < today) {
    errors.startDate = '出发日期不能早于今天';
  }

  if (!form.endDate || !DATE_REGEX.test(form.endDate)) {
    errors.endDate = '请选择有效的结束日期';
  } else if (form.startDate && form.endDate < form.startDate) {
    errors.endDate = '结束日期不能早于出发日期';
  } else if (form.startDate && DATE_REGEX.test(form.startDate) && DATE_REGEX.test(form.endDate)) {
    const startMs = new Date(`${form.startDate}T00:00:00Z`).getTime();
    const endMs = new Date(`${form.endDate}T00:00:00Z`).getTime();
    const durationDays = Math.round((endMs - startMs) / (86400 * 1000)) + 1;
    if (durationDays > 10) {
      errors.endDate = '行程最多支持10天';
    }
  }

  if (!Number.isInteger(form.peopleCount) || form.peopleCount < 1 || form.peopleCount > 20) {
    errors.peopleCount = '出行人数必须在1至20人之间';
  }

  if (form.departureCity && form.departureCity.trim().length > 50) {
    errors.departureCity = '出发城市不能超过50个字';
  }

  if (form.budget.trim()) {
    const budgetStr = form.budget.trim();
    const budgetNum = Number(budgetStr);
    const validFormat = /^\d+(\.\d{1,2})?$/.test(budgetStr);
    if (isNaN(budgetNum) || !validFormat || budgetNum < 0 || budgetNum > 1_000_000) {
      errors.budget = '预算需在0至100万元之间，最多保留两位小数';
    }
  }

  if (form.additionalRequirements && form.additionalRequirements.trim().length > 500) {
    errors.additionalRequirements = '补充要求不能超过500字';
  }

  const isValid = Object.keys(errors).length === 0;

  if (!isValid) {
    return { isValid: false, errors };
  }

  const trimmedDeparture = form.departureCity.trim();
  const trimmedBudget = form.budget.trim();
  const trimmedRequirements = form.additionalRequirements.trim();

  const dto: CreateTripInput = {
    destination: trimmedDest,
    startDate: form.startDate,
    endDate: form.endDate,
    peopleCount: form.peopleCount,
    preferences: [...form.preferences],
    pace: form.pace,
    transportPreference: form.transportPreference,
    ...(trimmedDeparture ? { departureCity: trimmedDeparture } : {}),
    ...(trimmedBudget ? { budget: Math.round(Number(trimmedBudget) * 100) / 100 } : {}),
    ...(trimmedRequirements ? { additionalRequirements: trimmedRequirements } : {})
  };

  return { isValid: true, errors: {}, dto };
}

