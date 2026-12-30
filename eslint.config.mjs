import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

const recommended = firebaseRulesPlugin.configs?.['flat/recommended'] ?? firebaseRulesPlugin.configs?.recommended;

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*'],
  },
  ...(Array.isArray(recommended) ? recommended : recommended ? [recommended] : []),
];
