import { z } from "zod";

const text = z.string().max(2000);
const number = z.number().finite().nonnegative().max(100000);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const profileSchema = z.object({
  gender: z.enum(["male", "female", "prefer_not_to_say"]),
  age: z.number().positive().max(120),
  height: z.number().positive().max(300),
  currentWeight: z.number().positive().max(700),
  goalWeight: z.number().positive().max(700),
  activityLevel: z.enum(["sedentary","light","moderate","very","extreme"]),
  goal: z.enum(["lose","maintain","gain","muscle","overall"]),
});
export const accountDataSchema = z.object({
  profilePicture: z.string().max(150000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/).nullable().default(null),
  onboardingProfile: profileSchema.nullable(),
  foodDiary: z.array(z.object({
    id: z.string().min(1).max(150),
    mealType: z.enum(["breakfast","lunch","dinner","snacks"]),
    name: text, nameBn: text, description: text, descriptionBn: text,
    imageQuery: text, calories: number, protein: number, carbs: number, fat: number,
    fiber: number.nullable(), sugar: number.nullable(), time: z.string().max(30), loggedOn: date,
    ingredients: z.array(z.object({ name: text, nameBn: text, quantity: text, calories: number.nullable() })).max(100),
  })).max(20000),
  weightLog: z.array(z.object({date, kg: z.number().positive().max(700)})).max(10000),
  tasks: z.array(z.object({id: text,label: text,labelBn: text,completed:z.boolean()})).max(200),
  reminders: z.array(z.object({id:text,icon:text,title:text,titleBn:text,description:text,descriptionBn:text,time:text,completed:z.boolean()})).max(200),
});
export type AccountData = z.infer<typeof accountDataSchema>;
export const emptyAccountData = (): AccountData => ({
  profilePicture: null, onboardingProfile: null, foodDiary: [], weightLog: [], tasks: [], reminders: [],
});
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function mergeRows<T>(base: T[], local: T[], remote: T[], key: (v: T) => string): T[] {
  const before = new Map(base.map(v => [key(v), v]));
  const after = new Map(local.map(v => [key(v), v]));
  const result = new Map(remote.map(v => [key(v), v]));
  for (const id of before.keys()) if (!after.has(id)) result.delete(id);
  for (const [id, value] of after) if (!equal(value, before.get(id))) result.set(id, value);
  return [...result.values()];
}

/** Apply only local changes since base, preserving independent edits from other devices. */
export function mergeAccountData(base: AccountData, local: AccountData, remote: AccountData): AccountData {
  let profile = remote.onboardingProfile;
  if (!equal(base.onboardingProfile, local.onboardingProfile)) {
    if (!local.onboardingProfile || !base.onboardingProfile || !profile) profile = local.onboardingProfile;
    else {
      profile = {...profile};
      for (const key of Object.keys(local.onboardingProfile) as (keyof NonNullable<typeof profile>)[]) {
        if (local.onboardingProfile[key] !== base.onboardingProfile[key])
          Object.assign(profile, {[key]: local.onboardingProfile[key]});
      }
    }
  }
  return {
    profilePicture: (local.profilePicture ?? null) !== (base.profilePicture ?? null) ? (local.profilePicture ?? null) : (remote.profilePicture ?? null),
    onboardingProfile: profile,
    foodDiary: mergeRows(base.foodDiary, local.foodDiary, remote.foodDiary, x => x.id),
    weightLog: mergeRows(base.weightLog, local.weightLog, remote.weightLog, x => x.date).sort((a,b) => a.date.localeCompare(b.date)),
    tasks: mergeRows(base.tasks,local.tasks,remote.tasks,x=>x.id),
    reminders: mergeRows(base.reminders,local.reminders,remote.reminders,x=>x.id),
  };
}
