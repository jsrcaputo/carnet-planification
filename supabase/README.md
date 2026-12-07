# Configuration de la synchronisation Supabase — Ma planif

Guide rapide pour activer l’authentification (Google personnel + courriel/mot de passe) et la sauvegarde cloud dans *Ma planif*.

---

## 1. Créer le projet Supabase (région Montréal)

1. Créez un compte sur [supabase.com](https://supabase.com) et activez **l’authentification à deux facteurs (2FA)** sur votre compte administrateur.
2. Cliquez sur **New project**.
3. Choisissez la région **`ca-central-1` (Canada Central — Montréal)** pour héberger les données au Canada (Loi 25).
4. Notez le mot de passe de la base de données dans un gestionnaire de mots de passe.

---

## 2. Exécuter le schéma SQL

1. Dans votre projet Supabase, ouvrez **SQL Editor → New query**.
2. Collez tout le contenu du fichier [`supabase/schema.sql`](./schema.sql) et cliquez sur **Run**.
3. Cela crée :
   - la table `public.notebooks` (1 ligne par `(user_id, year_id)`, limite de 2 Mo par année) ;
   - le **RLS** (*Row Level Security*) : chaque enseignant ne voit et ne modifie que ses propres carnets ;
   - la fonction atomique `save_notebook` (anti-écrasement entre appareils + plafond de 15 années par compte) ;
   - la fonction `delete_my_account` (suppression complète du compte et des données).

---

## 3. Renseigner les clés publiques dans l’application

1. Dans Supabase, ouvrez **Project Settings → API** (ou **Data API** / **API Keys**).
2. Copiez :
   - **Project URL** (ex. `https://abcdefghijkl.supabase.co`)
   - **anon / publishable key** (⚠️ **jamais** la clé `service_role`, qui doit rester strictement secrète).
3. Collez ces deux valeurs dans [`js/cloud-config.js`](../js/cloud-config.js) :

```js
export const CLOUD_CONFIG = {
  url: 'https://VOTRE-PROJET.supabase.co',
  anonKey: 'VOTRE-CLE-ANON-PUBLIQUE',
};
```

> Tant que ces champs sont vides : sur `localhost`, un bouton « Synchro (à configurer) » affiche un rappel ; en production, l’interface cloud reste masquée.

---

## 4. Configurer les URLs de redirection (Auth)

Dans Supabase → **Authentication → URL Configuration** :

- **Site URL** : `https://planif.carnetdenotes.ca`
- **Redirect URLs** : ajoutez ces entrées :
  - `https://planif.carnetdenotes.ca/**`
  - `http://localhost:*/**`
  - `http://127.0.0.1:*/**`

---

## 5. Activer « Continuer avec Google »

1. Ouvrez [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → OAuth consent screen** :
   - Type : **External**, nom d’application : **Ma planif**, domaine autorisé : `supabase.co` (et `carnetdenotes.ca`).
   - Portées minimales : `userinfo.email`, `userinfo.profile`, `openid`.
2. Allez dans **Credentials → Create Credentials → OAuth client ID** :
   - Type : **Web application**
   - **Authorized redirect URIs** : `https://VOTRE-PROJET.supabase.co/auth/v1/callback`
3. Copiez le **Client ID** et le **Client Secret** dans Supabase → **Authentication → Sign In / Providers → Google**, puis activez Google.

---

## 6. Courriels personnalisés (recommandé dès que plusieurs collègues testent)

Le SMTP par défaut de Supabase Free est limité à environ 2 courriels/heure (inscriptions et « Mot de passe oublié »).

Dans Supabase → **Project Settings → Authentication → SMTP Settings**, vous pouvez brancher gratuitement un fournisseur comme **Resend** ou **Brevo** avec votre domaine `carnetdenotes.ca` (ex. `nepasrepondre@carnetdenotes.ca`) : meilleure délivrabilité dans les boîtes scolaires et plusieurs milliers de courriels gratuits par mois.

---

## 7. Vérifier le cloisonnement (test à 2 comptes)

Avant d’inviter vos collègues :
1. Créez deux comptes de test (A et B) dans *Ma planif*.
2. Ajoutez une séance dans le compte A et vérifiez dans le compte B qu’elle n’apparaît pas.
3. Modifiez depuis un deuxième navigateur sur le compte A pour vérifier l’apparition de la fenêtre de choix de synchro en cas de modification concurrente.
