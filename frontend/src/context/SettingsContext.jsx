import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { settingsAPI } from '../utils/api';

const SettingsContext = createContext(null);

// Default theme colors
const DEFAULT_THEME = {
    primary: '#6D0000',
    bg: '#f3f4f6',
    card_bg: '#ffffff',
    btn_bg: '#ef4444',
    sidebar: '#6D0000',
    header: '#ffffff'
};

// Helper: convert hex to RGB values
function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
    } : { r: 109, g: 0, b: 0 };
}

// Helper: darken a hex color by a percentage
function darkenColor(hex, percent) {
    const { r, g, b } = hexToRgb(hex);
    const factor = 1 - percent / 100;
    return `#${Math.round(r * factor).toString(16).padStart(2, '0')}${Math.round(g * factor).toString(16).padStart(2, '0')}${Math.round(b * factor).toString(16).padStart(2, '0')}`;
}

// Helper: lighten a hex color (mix with white)
function lightenColor(hex, percent) {
    const { r, g, b } = hexToRgb(hex);
    const factor = percent / 100;
    const lr = Math.round(r + (255 - r) * factor);
    const lg = Math.round(g + (255 - g) * factor);
    const lb = Math.round(b + (255 - b) * factor);
    return `#${lr.toString(16).padStart(2, '0')}${lg.toString(16).padStart(2, '0')}${lb.toString(16).padStart(2, '0')}`;
}

// Apply theme CSS variables to document
function isLightColor(hex) {
    const { r, g, b } = hexToRgb(hex);
    const channel = (value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    return luminance > 0.45;
}

function applySurfaceVars(root, prefix, hex) {
    const light = isLightColor(hex);
    root.style.setProperty(`--${prefix}`, hex);
    root.style.setProperty(`--${prefix}-text`, light ? '#1f2937' : '#ffffff');
    root.style.setProperty(`--${prefix}-muted`, light ? 'rgba(31, 41, 55, 0.62)' : 'rgba(255, 255, 255, 0.72)');
    root.style.setProperty(`--${prefix}-soft`, light ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.1)');
    root.style.setProperty(`--${prefix}-line`, light ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.14)');
}

function resolveCardBg(bg, card_bg) {
    const chosen = String(card_bg || '').trim().toLowerCase();
    if (!chosen || chosen === '#ffffff' || chosen === '#fff') {
        return isLightColor(bg) ? darkenColor(bg, 7) : lightenColor(bg, 16);
    }
    return card_bg;
}

function applyThemeToDOM(primary, bg, card_bg = '#ffffff', btn_bg = '#ef4444', sidebar = DEFAULT_THEME.sidebar, header = DEFAULT_THEME.header) {
    const root = document.documentElement;
    const rgb = hexToRgb(primary);
    const bgRgb = hexToRgb(bg);
    const resolvedCard = resolveCardBg(bg, card_bg);
    const cardRgb = hexToRgb(resolvedCard);
    const cardLight = isLightColor(resolvedCard);

    root.style.setProperty('--theme-primary', primary);
    root.style.setProperty('--theme-primary-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    root.style.setProperty('--theme-primary-dark', darkenColor(primary, 17));
    root.style.setProperty('--theme-primary-darker', darkenColor(primary, 30));
    root.style.setProperty('--theme-primary-darkest', darkenColor(primary, 58));
    root.style.setProperty('--theme-primary-light', lightenColor(primary, 60));
    root.style.setProperty('--theme-primary-lighter', lightenColor(primary, 80));
    
    root.style.setProperty('--theme-bg', bg);
    root.style.setProperty('--theme-bg-rgb', `${bgRgb.r}, ${bgRgb.g}, ${bgRgb.b}`);
    
    root.style.setProperty('--theme-card-bg', resolvedCard);
    root.style.setProperty('--theme-card-bg-rgb', `${cardRgb.r}, ${cardRgb.g}, ${cardRgb.b}`);
    root.style.setProperty('--theme-card-bg-hover', cardLight ? darkenColor(resolvedCard, 4) : lightenColor(resolvedCard, 8));
    root.style.setProperty('--theme-card-line', cardLight ? darkenColor(resolvedCard, 10) : lightenColor(resolvedCard, 14));

    root.style.setProperty('--theme-btn-bg', btn_bg);
    root.style.setProperty('--gradient-primary', `linear-gradient(135deg, ${btn_bg} 0%, ${darkenColor(btn_bg, 15)} 100%)`);
    applySurfaceVars(root, 'theme-sidebar', sidebar || primary);
    applySurfaceVars(root, 'theme-header', header || DEFAULT_THEME.header);
}

export function SettingsProvider({ children }) {
    const [settings, setSettings] = useState({
        app_logo: '/logo.png'
    });
    const [themeColors, setThemeColors] = useState(DEFAULT_THEME);
    const [companyName, setCompanyName] = useState('Absensi');
    const [loading, setLoading] = useState(true);

    // Apply theme on mount and when colors change
    useEffect(() => {
        applyThemeToDOM(themeColors.primary, themeColors.bg, themeColors.card_bg, themeColors.btn_bg, themeColors.sidebar, themeColors.header);
    }, [themeColors]);

    useEffect(() => {
        fetchSettings();
    }, []);

    const fetchSettings = async () => {
        try {
            const data = await settingsAPI.getAll();
            if (data) {
                setSettings(prev => ({ ...prev, ...data }));
                // Apply saved theme colors
                const primary = data.theme_primary_color || DEFAULT_THEME.primary;
                const bg = data.theme_bg_color || DEFAULT_THEME.bg;
                const card_bg = data.theme_card_bg_color || DEFAULT_THEME.card_bg;
                const btn_bg = data.theme_btn_bg_color || DEFAULT_THEME.btn_bg;
                const sidebar = data.theme_sidebar_color || primary;
                const header = data.theme_header_color || DEFAULT_THEME.header;
                setThemeColors({ primary, bg, card_bg, btn_bg, sidebar, header });
                applyThemeToDOM(primary, bg, card_bg, btn_bg, sidebar, header);
                // Load company name
                if (data.company_name) {
                    setCompanyName(data.company_name);
                }
            }
        } catch (error) {
            console.error('Fetch settings failed:', error);
        } finally {
            setLoading(false);
        }
    };

    // Update favicon dynamically
    useEffect(() => {
        if (settings.favicon_logo) {
            let link = document.querySelector("link[rel~='icon']");
            if (!link) {
                link = document.createElement('link');
                link.rel = 'icon';
                document.head.appendChild(link);
            }
            link.href = settings.favicon_logo;
        }
    }, [settings.favicon_logo]);

    const updateLogo = async (formData) => {
        try {
            const response = await settingsAPI.updateLogo(formData);
            if (response.logoPath) {
                const type = response.type || 'app_logo';
                setSettings(prev => ({ ...prev, [type]: response.logoPath }));
                return response;
            }
        } catch (error) {
            console.error('Update logo failed:', error);
            throw error;
        }
    };

    const removeLogo = async (type) => {
        await settingsAPI.removeLogo(type);
        setSettings(prev => ({ ...prev, [type]: '' }));
    };

    const updateLoginBrand = async (brand) => {
        const data = await settingsAPI.updateLoginBrand(brand);
        setSettings(prev => ({
            ...prev,
            login_brand_kicker: data.login_brand_kicker,
            login_brand_title: data.login_brand_title,
            login_brand_copy: data.login_brand_copy,
        }));
        return data;
    };

    const updateTheme = async (colors) => {
        try {
            const sidebar = colors.sidebar || colors.primary || DEFAULT_THEME.sidebar;
            const header = colors.header || DEFAULT_THEME.header;
            await settingsAPI.updateTheme({
                primary_color: colors.primary,
                bg_color: colors.bg,
                card_bg_color: colors.card_bg || '#ffffff',
                btn_bg_color: colors.btn_bg || DEFAULT_THEME.btn_bg,
                sidebar_color: sidebar,
                header_color: header
            });
            const next = { ...colors, sidebar, header };
            setThemeColors(next);
            applyThemeToDOM(next.primary, next.bg, next.card_bg, next.btn_bg, next.sidebar, next.header);
        } catch (error) {
            console.error('Update theme failed:', error);
            throw error;
        }
    };

    const updateDriverVehicleFeatures = async (enabled) => {
        const data = await settingsAPI.updateDriverVehicleFeatures(enabled);
        setSettings(prev => ({
            ...prev,
            driver_vehicle_features_enabled: data.driver_vehicle_features_enabled
        }));
        return data;
    };

    const updateVisitTracking = async (enabled, mode = 'detail') => {
        const data = await settingsAPI.updateVisitTracking(enabled, mode);
        setSettings(prev => ({
            ...prev,
            visit_tracking_enabled: data.visit_tracking_enabled,
            visit_tracking_mode: data.visit_tracking_mode
        }));
        return data;
    };

    const updatePayslipShowLogo = async (showLogo) => {
        const value = showLogo ? 'true' : 'false';
        await settingsAPI.updatePayslipLogo(showLogo);
        setSettings(prev => ({ ...prev, payslip_show_logo: value }));
    };

    const updatePayslipFields = async (config) => {
        const data = await settingsAPI.updatePayslipFields(config);
        if (data.payslip_fields) {
            setSettings(prev => ({ ...prev, payslip_fields: data.payslip_fields }));
        }
        return data;
    };

    const updateCompanyName = async (name) => {
        try {
            const token = localStorage.getItem('token');
            const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
            const res = await fetch(`${API}/settings/company-name`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ company_name: name })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Gagal menyimpan nama perusahaan');
            setCompanyName(name);
        } catch (error) {
            console.error('Update company name failed:', error);
            throw error;
        }
    };

    // Preview theme without saving (for live preview)
    const previewTheme = useCallback((colors) => {
        applyThemeToDOM(colors.primary, colors.bg, colors.card_bg || '#ffffff', colors.btn_bg || DEFAULT_THEME.btn_bg, colors.sidebar || colors.primary, colors.header || DEFAULT_THEME.header);
    }, []);

    // Reset preview to saved colors
    const resetPreview = useCallback(() => {
        applyThemeToDOM(themeColors.primary, themeColors.bg, themeColors.card_bg, themeColors.btn_bg, themeColors.sidebar, themeColors.header);
    }, [themeColors]);

    return (
        <SettingsContext.Provider value={{
            settings, loading, fetchSettings, updateLogo, removeLogo, updateLoginBrand, updatePayslipShowLogo, updatePayslipFields,
            driverVehicleEnabled: settings.driver_vehicle_features_enabled !== 'false',
            updateDriverVehicleFeatures,
            visitTrackingEnabled: settings.visit_tracking_enabled !== 'false',
            visitTrackingSimple: settings.visit_tracking_mode === 'simple',
            visitTrackingMode: settings.visit_tracking_mode === 'simple' ? 'simple' : 'detail',
            updateVisitTracking,
            themeColors, updateTheme, previewTheme, resetPreview,
            companyName, updateCompanyName,
            DEFAULT_THEME
        }}>
            {children}
        </SettingsContext.Provider>
    );
}

export function useSettings() {
    const context = useContext(SettingsContext);
    if (!context) {
        throw new Error('useSettings must be used within SettingsProvider');
    }
    return context;
}
