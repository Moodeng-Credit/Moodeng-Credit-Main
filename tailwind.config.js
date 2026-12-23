/** @type {import('tailwindcss').Config} */
export default {
   content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
   darkMode: 'class',
   theme: {
      extend: {
         fontFamily: {
            sans: ['SF Pro Display', 'SF Pro Fallback', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
            knewave: ['Knewave', 'cursive']
         },
         colors: {
            md: {
               primary: {
                  100: '#f1e9fd',
                  300: '#d6bcfa',
                  400: '#c8a6f8',
                  500: '#914cf2',
                  800: '#914cf2',
                  900: '#8336f0',
                  1100: '#8336F0',
                  1200: '#6010d2',
                  1500: '#470b9a',
                  2000: '#1c053d',
                  2100: '#9810fa'
               },
               heading: '#040033',
               neutral: {
                  50: '#fdfbfd',
                  100: '#fdfcfd',
                  200: '#f9f8fa',
                  300: '#f2f0f5',
                  400: '#f0f0f0',
                  500: '#c0b9c8',
                  600: '#b5acbe',
                  700: '#6d6d6d',
                  800: '#9e92aa',
                  1000: '#877897',
                  1200: '#70617f',
                  1400: '#594d65',
                  1500: '#4d4359',
                  1700: '#362f3f',
                  1900: '#1f1c25',
                  2000: '#141218'
               },
               green: {
                  100: '#d6f8e6',
                  600: '#008624',
                  700: '#1aa45b',
                  800: '#16884b',
                  900: '#116b3c'
               },
               blue: {
                  200: '#a3d1ff',
                  400: '#466dde',
                  500: '#1a8dff',
                  600: '#0076eb',
                  700: '#155dfc',
                  800: '#0053a5',
                  1000: '#00305f'
               },
               slate: {
                  500: '#62748e',
                  600: '#45556c',
                  700: '#314158'
               },
               yellow: {
                  100: '#fff8e1',
                  700: '#d3aa00'
               },
               red: {
                  100: '#fed7da',
                  300: '#fb3748',
                  400: '#ff0420',
                  500: '#dd0417',
                  600: '#d92121',
                  800: '#b60413'
               },
               timeline: {
                  active: '#534AB7',
                  bg: '#F1EFE8',
                  border: '#B4B2A9',
                  text: '#888780'
               }
            },
            // Borrower dashboard (dashboard-v2) surfaces. Light/dark values live in globals.css; these class
            // names aren't matched by the global dark-mode remap there, so the dashboard themes on its own.
            dv2: {
               page: 'var(--dv2-page)',
               card: 'var(--dv2-card)',
               'card-tint': 'var(--dv2-card-tint)',
               tab: 'var(--dv2-tab)',
               // Text drawn on the illustrated hero scene, which isn't themed: stays dark in both modes.
               scene: '#1c053d'
            }
         },
         spacing: {
            'md-0': '4px',
            'md-1': '8px',
            'md-2': '12px',
            'md-3': '16px',
            'md-4': '20px',
            'md-5': '24px'
         },
         borderRadius: {
            'md-xs': '10px',
            'md-sm': '4px',
            'md-sm-md': '14px',
            'md-md': '8px',
            'md-lg': '16px',
            'md-xl': '20px',
            'md-pill': '500px',
            'md-input': '12px'
         },
         maxWidth: {
            modal: '440px'
         },
         boxShadow: {
            'md-card': '0px 2px 4px 0px rgba(27, 28, 29, 0.04)',
            'md-nav': '0px 4px 40.8px 0px rgba(0, 0, 0, 0.08)'
         },
         fontSize: {
            'md-display': ['34px', { lineHeight: '1.2', letterSpacing: '-0.04em', fontWeight: '590' }],
            'md-h3': ['28px', { lineHeight: '1.2', letterSpacing: '-0.04em', fontWeight: '590' }],
            'md-h4': ['24px', { lineHeight: '1.2', letterSpacing: '-0.04em', fontWeight: '590' }],
            'md-h5': ['18px', { lineHeight: '1.2', letterSpacing: '-0.04em', fontWeight: '590' }],
            'md-h6': ['20px', { lineHeight: '1.2', letterSpacing: '-0.04em', fontWeight: '590' }],
            'md-b1': ['16px', { lineHeight: '24px', letterSpacing: '-0.02em' }],
            'md-b2': ['14px', { lineHeight: '21px', letterSpacing: '-0.02em' }],
            'md-b3': ['12px', { lineHeight: '18px', letterSpacing: '-0.02em' }],
            'md-b4': ['10px', { lineHeight: '15px', letterSpacing: '-0.02em' }]
         }
      }
   },
   plugins: []
};
