/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class', '.dark-mode'],
  content: [
    './src/**/*.js',
    './src/**/*.jsx',
    './src/**/*.ts',
    './src/**/*.tsx',
    './index.html',
  ],
  theme: {
    extend: {
      colors: {
        background: 'var(--bg-primary)',
        foreground: 'var(--text-primary)',
        card: {
          DEFAULT: 'var(--bg-secondary)',
          foreground: 'var(--text-primary)',
        },
        popover: {
          DEFAULT: 'var(--bg-secondary)',
          foreground: 'var(--text-primary)',
        },
        primary: {
          DEFAULT: 'var(--button-bg)',
          foreground: '#ffffff',
          hover: 'var(--button-hover)',
        },
        secondary: {
          DEFAULT: 'var(--bg-tertiary)',
          foreground: 'var(--text-primary)',
          hover: 'var(--bg-tertiary-hover)',
        },
        muted: {
          DEFAULT: 'var(--bg-tertiary)',
          foreground: 'var(--text-secondary)',
        },
        accent: {
          DEFAULT: 'var(--bg-tertiary)',
          foreground: 'var(--text-primary)',
        },
        destructive: {
          DEFAULT: 'var(--semantic-error-bg)',
          foreground: '#ffffff',
          hover: 'var(--semantic-error-hover)',
        },
        success: {
          DEFAULT: 'var(--semantic-success-bg)',
          foreground: '#ffffff',
          hover: 'var(--semantic-success-hover)',
        },
        warning: {
          DEFAULT: 'var(--semantic-warning-bg)',
          foreground: '#ffffff',
          hover: 'var(--semantic-warning-hover)',
        },
        border: 'var(--border-color)',
        input: 'var(--input-border)',
        ring: 'var(--focus-ring-color)',
        btn: {
          save: 'var(--semantic-success-bg)',
          'save-hover': 'var(--semantic-success-hover)',
          load: 'var(--btn-load-bg)',
          'load-hover': 'var(--btn-load-hover)',
          cycle: 'var(--btn-cycle-bg)',
          'cycle-hover': 'var(--btn-cycle-hover)',
          copy: 'var(--btn-copy-bg)',
          'copy-hover': 'var(--btn-copy-hover)',
          discussion: 'var(--btn-discussion-bg)',
          'discussion-hover': 'var(--btn-discussion-hover)',
          export: 'var(--semantic-warning-bg)',
          'export-hover': 'var(--semantic-warning-hover)',
          reset: 'var(--semantic-error-bg)',
          'reset-hover': 'var(--semantic-error-hover)',
        },
      },
      textColor: {
        destructive: {
          DEFAULT: 'var(--error-text)',
          foreground: '#ffffff',
        },
        success: {
          DEFAULT: 'var(--success-text)',
          foreground: '#ffffff',
        },
        warning: {
          DEFAULT: 'var(--warning-text)',
          foreground: '#ffffff',
        },
      },
      borderRadius: {
        lg: '0.5rem',
        md: '0.375rem',
        sm: '0.25rem',
      },
      spacing: {
        navbar: '56px',
        panel: '280px',
      },
      zIndex: {
        panel: '100',
        dropdown: '200',
        modal: '1500',
        toast: '400',
        tooltip: '500',
      },
      boxShadow: {
        panel: '0 4px 12px rgba(0, 0, 0, 0.15)',
        'panel-dark': '0 4px 12px rgba(0, 0, 0, 0.4)',
      },
      animation: {
        'fade-in': 'fadeIn 150ms ease-out',
        'slide-in-right': 'slideInRight 200ms ease-out',
        'slide-in-left': 'slideInLeft 200ms ease-out',
        'slide-in-up': 'slideInUp 200ms ease-out',
        'scale-in': 'scaleIn 150ms ease-out',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideInLeft: {
          '0%': { transform: 'translateX(-100%)', opacity: '0' },
          '100%': { transform: 'translateX(0)', opacity: '1' },
        },
        slideInUp: {
          '0%': { transform: 'translateY(10px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        scaleIn: {
          '0%': { transform: 'scale(0.95)', opacity: '0' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
      },
    },
  },
  plugins: [],
};
