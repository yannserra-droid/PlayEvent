# Event Slate — version hébergée

Application de pilotage pour régisseurs (spectacle vivant, événementiel). Le front est `public/index.html` (fichier unique) ; le serveur est fait de fonctions Vercel dans `api/`.

## Ce que fait le serveur
- **Adresse Event Slate** : chaque régisseur crée dans *Réglages → Messagerie* une adresse personnelle (`prenom.nom.xxxxxx@in.playevent.fr`). Tout e-mail transféré vers cette adresse est stocké et analysé.
- **Connexion Gmail** (OAuth Google) : lecture de la boîte, envoi des réponses et brouillons depuis l'adresse du régisseur.
- **Passerelle `/api/mcp`** : expose les mêmes outils que le connecteur Gmail de Claude (`search_threads`, `get_thread`, `get_message`, `send_message`, `reply`, `forward`, `create_draft`). Les e-mails transférés et ceux de Gmail apparaissent ensemble, sans doublon.
- **IA `/api/ai`**, fournisseur au choix : Mistral, Claude, OpenAI, Gemini ou tout service compatible OpenAI (dont un modèle open source sur votre serveur via Ollama). Chaque régisseur choisit dans *Réglages → IA* ; en cas de panne, bascule automatique sur une autre IA configurée ; consommation (appels, tokens) suivie par mois. Usages : : analyse des e-mails → projets à créer ou mettre à jour (*Messages → Projets détectés*), liste de courses, documents, devis, réponses rédigées.

- **Transferts VTC** `/api/vtc` : chaque mission envoyée à un VTC contient un lien signé vers une page de confirmation (sans compte à créer) où il confirme ou refuse et donne le nom, le portable et l'immatriculation du chauffeur. Les réponses par e-mail (référence `PE-XXXX` dans l'objet) sont aussi lues et mettent le statut à jour. Les temps de trajet sont calculés avec le service d'itinéraires de l'IGN (Géoplateforme, gratuit).

## Hébergement
- **Cloudflare Workers (recommandé)** : `wrangler.toml` est prêt. Un seul Worker sert le site (`public/`) et l'API (`/api/*`, via `src/worker.js`, qui réutilise le code de `api/`). Dans Cloudflare : Workers et Pages → Créer une application → Depuis le dépôt Git → Connecter GitHub → dépôt `playevent` → nom du projet `playevent`, commande de build vide, commande de déploiement `npx wrangler deploy`. Les variables de `.env.example` se saisissent ensuite dans Paramètres → Variables et secrets.
- **Vercel** : le même dépôt fonctionne tel quel (`vercel.json`).

## Mise en route (une fois)
1. **Supabase** : créer un projet, exécuter `supabase/schema.sql` dans SQL Editor, noter l'URL et la clé `service_role`.
2. **Domaine de réception** (ex. `in.playevent.fr`) sur **Cloudflare** : Email Routing → activer → règle « catch-all » → *Envoyer à un Worker* → créer le Worker avec `cloudflare/email-worker.js` et les variables `PLAYEVENT_URL` et `INBOUND_SECRET`. (Alternative : webhook Inbound de Postmark vers `https://…/api/inbound?key=INBOUND_SECRET`.)
3. **Google Cloud** : créer un projet → activer *Gmail API* → écran de consentement OAuth (type *Externe*, statut **En test**, ajouter jusqu'à 100 adresses de testeurs) → Identifiants → *ID client OAuth, application Web* avec l'URI de redirection `https://VOTRE-DOMAINE/api/google/callback`. Portée utilisée : `gmail.modify` (lecture + envoi + brouillons).
4. **IA** : créer au moins une clé (par ex. Mistral : console.mistral.ai → API Keys, paiement à l'usage) et la renseigner. Vérifiez les noms de modèles du moment dans la documentation de chaque fournisseur.
5. **Hébergement** : importer ce dépôt dans Cloudflare Workers (ou Vercel), renseigner les variables de `.env.example`, déployer.
6. **Vérification Google** (pour ouvrir à tous les Gmail) : soumettre l'application depuis l'écran de consentement. La portée Gmail est « restreinte » : Google demande une politique de confidentialité, une vidéo de démonstration et une évaluation de sécurité (CASA) annuelle par un laboratoire agréé. Une fois validée, tous les utilisateurs Gmail peuvent se connecter ; seule l'évaluation annuelle est à renouveler.

## Secrets à saisir dans Cloudflare (Paramètres → Variables et secrets)
- `SUPABASE_SERVICE_KEY` : clé service_role du projet Supabase « playevent » (Paris).
- `TOKEN_KEY` : 32 octets aléatoires en base64 (chiffrement des accès Gmail).
- `VAPID_PRIVATE` : clé privée des notifications push (la clé publique est dans `wrangler.toml`).
- Plus tard : `MISTRAL_API_KEY` (IA), `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (Gmail), `INBOUND_DOMAIN` / `INBOUND_SECRET` (adresses Event Slate).

## Sécurité
- Connexion obligatoire avec double authentification (mot de passe + code TOTP d'une application d'authentification), gérée par Supabase Auth ; le serveur refuse toute session qui n'a pas validé le second facteur.
- Les jetons Google sont chiffrés (AES-256-GCM, `TOKEN_KEY`) ; la base n'est accessible qu'au serveur (RLS sans politique).
- Le compte régisseur est identifié par une clé aléatoire conservée dans le navigateur (seule son empreinte SHA-256 est en base).
- Le webhook de réception exige `INBOUND_SECRET`. Message de 20 Mo max.
- À prévoir avant ouverture large : connexion par e-mail (lien magique) pour retrouver son compte sur un autre appareil, et synchronisation des projets côté serveur (aujourd'hui dans le navigateur).
