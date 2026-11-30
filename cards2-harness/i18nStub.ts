// Harness only: the app's language from ?lang= (no provider, no translations bundle).
const locale = new URLSearchParams(window.location.search).get('lang') === 'fil' ? 'fil' : 'en';
export const useLocalization = () => ({ locale });
