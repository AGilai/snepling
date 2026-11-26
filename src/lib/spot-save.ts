export const DUPLICATE_SPOT_MESSAGE = "מזהה הכתובת כבר שייך למסלול קיים. בחרו מזהה אחר; המסלול הקיים לא שונה.";

export function assertNewSpotId(id: string, existingIds: readonly string[]) {
  if (existingIds.includes(id)) throw new Error(DUPLICATE_SPOT_MESSAGE);
}

export const SPOT_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
export const SPOT_VIDEO_ACCEPT = "video/mp4,video/webm,video/ogg,.mp4,.webm,.ogv";

export function validateSpotVideo(file: { name: string; size: number; type: string }) {
  if (file.size > SPOT_VIDEO_MAX_BYTES) throw new Error("הסרטון גדול מדי. מגבלת ההעלאה היא 100MB לסרטון.");
  if (!/\.(mp4|webm|ogv|ogg)$/i.test(file.name) || !["", "video/mp4", "video/webm", "video/ogg"].includes(file.type)) {
    throw new Error("יש לבחור סרטון MP4, WebM או Ogg המתאים לצפייה בדפדפן.");
  }
}