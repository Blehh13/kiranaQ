import QR from "qrcode";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
/** Always black on white with a quiet border, whatever the theme, so any camera can read it. */
export function Qr({ value, size = 232, label }: { value: string; size?: number; label: string }) {
  const m = QR.create(value, { errorCorrectionLevel: "M" }).modules, n = m.size; let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ backgroundColor: "#FFFFFF", padding: 14, borderRadius: 12, alignSelf: "center" }}><Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}><Path d={d} fill="#0B0B0B" /></Svg></View>;
}
