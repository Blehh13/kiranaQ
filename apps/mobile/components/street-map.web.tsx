/* The browser preview shows only the lane plan. Street maps use MapLibre Native, which runs in the Android app. */
import { LanePlan, type MapProps } from "./lane-plan";
export const LaneMap = (p: MapProps) => <LanePlan {...p} />;
export const saveStreets = async (_l: string, _p: unknown, _f: (n: number) => void): Promise<void> => { throw new Error("Street maps are saved in the Android app."); };
export const streetsSaved = async (_: string) => false;
