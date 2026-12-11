const messages = {
  timeout: 'La recherche a dépassé le temps disponible. Essayez avec moins d’articles à la fois.',
  input_limit: 'La demande a produit trop de données. Essayez avec moins d’articles à la fois.',
  tool_limit: 'La demande nécessite trop d’étapes. Essayez avec moins d’articles à la fois.',
  round_limit: 'La demande nécessite trop d’étapes. Essayez avec moins d’articles à la fois.',
  output_limit: 'La réponse d’OpenAI était trop longue. Essayez avec moins d’articles à la fois.',
  provider_rate_limit: 'OpenAI limite actuellement les appels. Réessayez dans quelques instants.',
  provider_access: 'OpenAI refuse l’accès. Vérifiez la clé et le modèle configurés pour l’Agent.',
  provider_response: 'OpenAI a interrompu sa réponse. Vous pouvez relancer la demande.',
  provider_unavailable: 'OpenAI est temporairement indisponible. Réessayez dans quelques instants.'
};

export function agentError(code, message) {
  return Object.assign(new Error(message), { agentCode: code });
}

export function agentErrorMessage(error, timedOut) {
  const code = timedOut ? 'timeout' : error?.agentCode;
  return messages[code] || 'L’Agent n’a pas pu terminer. Vous pouvez lancer une nouvelle demande.';
}
