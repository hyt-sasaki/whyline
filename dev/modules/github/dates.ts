// GitHub の時刻を、日本時間の日付と時刻で表す。
export const day = 86_400_000;
export const jst = 9 * 3_600_000;
export const localDate = (time: number) => new Date(time + jst).toISOString().slice(0, 10);
export const localTime = (time: number) => new Date(time + jst).toISOString().slice(0, 16).replace("T", " ") + " JST";
