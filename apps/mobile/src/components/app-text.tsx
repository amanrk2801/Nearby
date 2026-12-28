import { StyleSheet, Text, type TextProps } from 'react-native';
import { fonts, type Theme, useTheme } from '@/theme';

interface Props extends TextProps {
  variant?: 'hero' | 'title' | 'body' | 'strong' | 'small';
  color?: keyof Theme;
}

export function AppText({ variant = 'body', color = 'text', style, ...rest }: Props) {
  const theme = useTheme();
  const isHeading = variant === 'hero' || variant === 'title';
  return (
    <Text
      accessibilityRole={isHeading ? 'header' : undefined}
      style={[styles[variant], { color: theme[color] }, style]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  hero: { fontFamily: fonts.display, fontSize: 38, lineHeight: 44 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36 },
  body: { fontFamily: fonts.body, fontSize: 17, lineHeight: 26 },
  strong: { fontFamily: fonts.strong, fontSize: 17, lineHeight: 26 },
  small: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
});
