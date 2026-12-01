/**
 * Styles by Gathoni — Brand Identity & Material 3 Expressive Design Tokens
 * Source: styles_by_gathoni_brand_book_by_pomelli.pdf & Google Material Expressive Guide
 */

export const BRAND = {
  name: 'Styles by Gathoni',
  tagline: 'True luxury is in the fit.',
  values: ['Bespoke Craftsmanship', 'Personalization', 'Precision', 'Exclusivity'] as const,
  logo: {
    clearSpacePx: 40,
    minWidthPx: 100,
  },
  typography: {
    displayFont: '"Playfair Display", Georgia, serif',
    bodyFont: '"DM Sans", system-ui, -apple-system, sans-serif',
  },
  palette: {
    snowWhite: '#F8F9FA',
    carrotOrange: '#FF8533',
    obsidianBlack: '#1A1A1A',
    stormGray: '#636E72',
  },
} as const;

export const MATERIAL_TOKENS = {
  light: {
    primary: '#FF8533',
    onPrimary: '#1A1A1A',
    primaryContainer: '#FFE0CC',
    onPrimaryContainer: '#3D1800',
    secondary: '#1A1A1A',
    onSecondary: '#F8F9FA',
    tertiary: '#636E72',
    onTertiary: '#F8F9FA',
    background: '#F8F9FA',
    onBackground: '#1A1A1A',
    surface: '#FFFFFF',
    surfaceContainer: '#F1F3F5',
    surfaceContainerHigh: '#E9ECEF',
    onSurface: '#1A1A1A',
    onSurfaceVariant: '#636E72',
    outline: '#CBD5E1',
    error: '#C62828',
    onError: '#FFFFFF',
    success: '#2E7D32',
    warning: '#E65100',
  },
} as const;

