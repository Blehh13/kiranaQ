import type { LatLng } from "@kiranaq/shared";
import { LanePlan } from "./lane-plan";
/** Browser preview: the lane plan stands in for the street map. Use the arrows to move the pin. */
export const PinMap = ({ value, shops }: { value: LatLng; onChange: (p: LatLng) => void; shops: (LatLng & { id: string; name: string })[] }) => <LanePlan label="The pin among the lane's shops" shops={shops} drops={[{ id: "pin", name: "Here", ...value }]} />;
