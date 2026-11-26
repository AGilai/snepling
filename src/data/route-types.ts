import { z } from "zod";

export const ROUTE_TYPES = ["נחל", "מצוק", "קניון", "מערה", "אחר"] as const;
export type RouteType = (typeof ROUTE_TYPES)[number];
export const routeTypeSchema = z.enum(ROUTE_TYPES);

/** Which editor fields apply to each route type. */
export type RouteTypeFields = { waterfalls: boolean; water: boolean; rope: boolean };
export const ROUTE_TYPE_FIELDS: Record<RouteType, RouteTypeFields> = {
  "נחל": { waterfalls: true, water: true, rope: true },
  "קניון": { waterfalls: true, water: true, rope: true },
  "מצוק": { waterfalls: true, water: false, rope: true },
  "מערה": { waterfalls: false, water: false, rope: false },
  "אחר": { waterfalls: true, water: true, rope: true },
};
export const fieldsForRouteType = (t?: RouteType): RouteTypeFields => ROUTE_TYPE_FIELDS[t ?? "אחר"];