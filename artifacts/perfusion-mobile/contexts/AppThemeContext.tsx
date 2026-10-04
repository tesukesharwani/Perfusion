import {
  createContext,
  useContext,
  type PropsWithChildren,
} from "react";
import { Appearance, Platform } from "react-native";

// Keep native controls light too, independently of the phone's appearance.
// React Native Web does not implement Appearance.setColorScheme.
if (Platform.OS !== "web") Appearance.setColorScheme("light");

export type AppTheme = "light";

type AppThemeContextValue = {
  readonly theme: AppTheme;
};

const AppThemeContext = createContext<AppThemeContextValue | null>(null);
const LIGHT_THEME: AppThemeContextValue = { theme: "light" };

export function AppThemeProvider({ children }: PropsWithChildren) {
  return (
    <AppThemeContext.Provider value={LIGHT_THEME}>
      {children}
    </AppThemeContext.Provider>
  );
}

export function useAppTheme() {
  const context = useContext(AppThemeContext);
  if (!context) {
    throw new Error("useAppTheme must be used within AppThemeProvider");
  }
  return context;
}