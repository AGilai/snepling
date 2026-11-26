import img1 from "@/assets/spot-1.jpg";
import img2 from "@/assets/spot-2.jpg";
import img3 from "@/assets/spot-3.jpg";
import img4 from "@/assets/spot-4.jpg";
import type { RouteType } from "./route-types";
import type { ImageReferences } from "@/lib/image-references";

export type Region = "רמת הגולן" | "הגליל העליון" | "הגליל התחתון" | "הכרמל" | "העמקים" | "השרון" | "השפלה" | "צפון" | "מרכז" | "ירושלים ומדבר יהודה" | "ים המלח" | "נגב" | "הערבה" | "אילת";
export type Difficulty = "קל" | "בינוני" | "קשה";
export const REGIONS: Region[] = ["רמת הגולן", "הגליל העליון", "הגליל התחתון", "הכרמל", "העמקים", "השרון", "השפלה", "צפון", "מרכז", "ירושלים ומדבר יהודה", "ים המלח", "נגב", "הערבה", "אילת"];
export const DIFFICULTIES: Difficulty[] = ["קל", "בינוני", "קשה"];

export interface Waterfall {
  name: string;
  height: number;
  station: string;
  bolts: string;
  inspected: string;
  notes?: string;
}

export interface Spot {
  imageReferences?: ImageReferences;
  routeType?: RouteType;
  id: string; name: string; region: Region; difficulty: Difficulty;
  lat: number; lng: number; height: number; duration: string; length: string;
  waterfallCount: number; waterState: string; season: string; ropeLength: string;
  summary: string; description: string; gear: string[]; directions: string;
  parking: string; shuttle: string; exit: string; images: string[]; videos?: string[]; waterfalls: Waterfall[]; aerialImage?: string; extraParking?: { label: string; lat: number; lng: number };
}

const demoNotice = "נתוני הדגמה בלבד — טרם אומתו בשטח";

export const SPOTS: Spot[] = [
  {
    id: "nahal-darga", name: "נחל דרגה", routeType: "נחל", region: "ירושלים ומדבר יהודה", difficulty: "קשה", lat: 31.585, lng: 35.39,
    height: 30, duration: "7–9 שעות", length: "כ־6 ק״מ", waterfallCount: 5, waterState: "גבים משתנים לפי העונה", season: "סתיו–אביב, ללא חשש שיטפונות", ropeLength: "60 מ׳",
    summary: "קניון מדברי קלאסי עם סדרת מפלים יבשים וגבים.", description: "מסלול רטוב־יבש במדבר יהודה הכולל גלישות, שחייה בגבים והליכה בערוץ עמוק. המסלול מחייב ניסיון, כושר טוב ובדיקה מוקדמת של תחזית השיטפונות.",
    gear: ["חבל 60 מ׳", "חבל משיכה", "רתמה ואמצעי חיכוך", "קסדה", "חליפת ים לפי העונה", "4 ליטר מים לאדם", "פנס ראש"],
    directions: "מכביש 90 פונים מערבה לכיוון מצוקי דרגות וממשיכים אל החניה המסומנת.", parking: "חניון עליון ליד מצוקי דרגות", shuttle: "נדרשת הקפצת רכב לנקודת הסיום ליד כביש 90", exit: "יציאה מזרחה בערוץ אל דרך העפר הסמוכה לכביש 90", images: [img1, img3],
    waterfalls: [
      { name: "מפל 1", height: 12, station: "עמדה טבעית", bolts: "2 בולטים", inspected: "לא אומת", notes: demoNotice },
      { name: "מפל 2", height: 18, station: "עמדה קבועה", bolts: "2 בולטים + שרשרת", inspected: "לא אומת" },
      { name: "מפל 3", height: 30, station: "עמדה קבועה", bolts: "3 בולטים", inspected: "לא אומת" },
      { name: "מפל 4", height: 9, station: "עמדה טבעית", bolts: "לא ידוע", inspected: "לא אומת" },
      { name: "מפל 5", height: 22, station: "עמדה קבועה", bolts: "2 בולטים", inspected: "לא אומת" },
    ],
  },
  {
    id: "nahal-yehudia", name: "נחל יהודייה – הבריכות", routeType: "נחל", region: "צפון", difficulty: "בינוני", lat: 32.93, lng: 35.7,
    height: 12, duration: "4–5 שעות", length: "כ־4 ק״מ", waterfallCount: 2, waterState: "מסלול רטוב; עומק וזרימה משתנים", season: "אביב–סתיו, בכפוף לפתיחת השמורה", ropeLength: "30 מ׳",
    summary: "גלישה לצד מפל אל בריכה עמוקה בין סלעי בזלת.", description: "מסלול רטוב ברמת הגולן הכולל הליכה על בזלת, ירידה לבריכות וגלישות קצרות. יש לבדוק מראש את פתיחת המסלול ואת עוצמת הזרימה.",
    gear: ["חבל 30 מ׳", "רתמה ואמצעי חיכוך", "קסדה", "נעליים לשטח רטוב", "שקית אטומה לציוד"], directions: "מכביש 87 נכנסים לחניון יהודייה והולכים בשביל המסומן עד ראש הערוץ.", parking: "חניון שמורת יהודייה (בתשלום)", shuttle: "לרוב מסלול מעגלי; יש לוודא מול השמורה", exit: "חזרה בשביל השמורה אל החניון", images: [img2, img1],
    waterfalls: [{ name: "המפל העליון", height: 12, station: "עמדה קבועה", bolts: "2 בולטים", inspected: "לא אומת" }, { name: "המפל התחתון", height: 8, station: "עמדה קבועה", bolts: "2 בולטים", inspected: "לא אומת" }],
  },
  {
    id: "nahal-mapalim", name: "הקניון האדום", routeType: "קניון", region: "אילת", difficulty: "קל", lat: 29.64, lng: 34.83,
    height: 6, duration: "כשעתיים", length: "כ־2 ק״מ", waterfallCount: 2, waterState: "יבש בדרך כלל", season: "אוקטובר–אפריל", ropeLength: "20 מ׳",
    summary: "קניון צר באבן חול אדומה עם מדרגות סלע קצרות.", description: "מסלול קצר ויפה בהרי אילת. המקטעים הטכניים קצרים, אך גם כאן נדרשים ציוד מתאים, הדרכה ובדיקת מזג אוויר.", gear: ["חבל 20 מ׳", "רתמה", "קסדה", "כובע", "2 ליטר מים לאדם"], directions: "מכביש 12 פונים לחניון הקניון האדום. הכניסה לערוץ במרחק כ־10 דקות הליכה.", parking: "חניון הקניון האדום", shuttle: "לא נדרשת במסלול הקצר", exit: "חזרה במסלול המסומן אל החניון", images: [img3],
    waterfalls: [{ name: "מדרגת גלישה 1", height: 4, station: "מעקה קבוע", bolts: "לא ידוע", inspected: "לא אומת" }, { name: "מדרגת גלישה 2", height: 6, station: "מעקה קבוע", bolts: "לא ידוע", inspected: "לא אומת" }],
  },
  {
    id: "carmel-cliff", name: "מצוק הכרמל – עין הוד", routeType: "מצוק", region: "מרכז", difficulty: "בינוני", lat: 32.7, lng: 34.98,
    height: 25, duration: "כ־3 שעות", length: "כ־1.5 ק״מ", waterfallCount: 1, waterState: "יבש", season: "כל השנה, למעט עומס חום או גשם", ropeLength: "50 מ׳",
    summary: "מצוק גיר עם נוף לים התיכון ועיגונים קבועים.", description: "גלישה אחת ארוכה במצוק גיר פתוח. נדרשת זהירות מאבנים רופפות ושמירת מרחק בין הקבוצות.", gear: ["חבל 50 מ׳", "רתמה ואמצעי חיכוך", "קסדה", "כפפות", "ערכת עזרה ראשונה"], directions: "מכביש 4 נוסעים לכיוון עין הוד, חונים במקום המותר וממשיכים ברגל בשביל.", parking: "חניה מוסדרת סמוך לעין הוד", shuttle: "לא נדרשת", exit: "שביל רגלי חוזר לראש המצוק", images: [img4],
    waterfalls: [{ name: "קיר הגלישה", height: 25, station: "עמדה קבועה", bolts: "2 בולטים + שרשרת", inspected: "לא אומת", notes: "חשש לאבנים רופפות" }],
  },
  {
    id: "ein-avdat", name: "מכתש רמון – ואדי ארדון", routeType: "נחל", region: "נגב", difficulty: "קשה", lat: 30.58, lng: 34.85,
    height: 40, duration: "כ־6 שעות", length: "כ־7 ק״מ", waterfallCount: 2, waterState: "יבש בדרך כלל", season: "אוקטובר–אפריל", ropeLength: "80 מ׳",
    summary: "גלישה גבוהה אל נוף מדברי פתוח במכתש.", description: "מסלול מאתגר הכולל גלישה חופשית, הליכה מדברית וניווט. נדרשים ניסיון בגלישה, יכולת בניית עיגון ותכנון מים קפדני.", gear: ["חבל 80 מ׳", "חבל משיכה", "רתמה ואמצעי חיכוך", "קסדה", "ציוד עיגון", "5 ליטר מים לאדם"], directions: "מכביש 40 לפני מצפה רמון פונים לדרך עפר מסומנת. מצב הדרך משתנה.", parking: "חניית שטח; ייתכן צורך ברכב גבוה", shuttle: "מומלץ לתאם רכב איסוף", exit: "דרך עפר במזרח המסלול", images: [img1, img4],
    waterfalls: [{ name: "המפל הגדול", height: 40, station: "עיגון טבעי/נבנה", bolts: "לא ידוע", inspected: "לא אומת" }, { name: "מפל היציאה", height: 14, station: "עמדה טבעית", bolts: "לא ידוע", inspected: "לא אומת" }],
  },
];

export const difficultyClass: Record<Difficulty, string> = { קל: "bg-success text-primary-foreground", בינוני: "bg-warning text-foreground", קשה: "bg-destructive text-primary-foreground" };
