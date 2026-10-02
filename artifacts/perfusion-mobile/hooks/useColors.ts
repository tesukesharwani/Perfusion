import colors from "@/constants/colors";
import { useAppTheme } from "@/contexts/AppThemeContext";

export function useColors() {
  const { theme } = useAppTheme();
  return { ...colors[theme], radius: colors.radius };
}
