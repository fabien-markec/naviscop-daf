import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Route publique d'invitation par lien.
//  - GET ?token=…   : valide le lien et renvoie le nom du dossier (pour l'écran d'accueil).
//  - POST {token, email, motDePasse} : crée le compte du client et l'active sur le dossier.
// Tout passe par la clé service_role (jamais exposée au navigateur). Le lien lui-même
// (un token UUID non devinable, à durée de vie limitée) fait office d'autorisation pour CRÉER
// un compte. Il ne donne aucun droit sur un compte existant : son mot de passe n'est jamais
// changé ici, et son rattachement exige le mot de passe habituel du compte.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SUPA_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

function admin() {
  return createClient(SUPA_URL!, SERVICE!, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Cherche un compte par email sur toutes les pages de l'annuaire (listUsers est paginé). */
async function trouverUtilisateurParEmail(db: SupabaseClient, email: string): Promise<string | undefined> {
  const perPage = 1000;
  for (let page = 1; page <= 1000; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const trouve = data.users.find((u) => u.email?.toLowerCase() === email);
    if (trouve) return trouve.id;
    if (data.users.length < perPage) return undefined;
  }
  return undefined;
}

/** Vérifie que le mot de passe fourni est bien celui du compte (preuve de propriété). */
async function motDePasseValide(email: string, motDePasse: string): Promise<boolean> {
  const verif = createClient(SUPA_URL!, SERVICE!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await verif.auth.signInWithPassword({ email, password: motDePasse });
  if (error || !data.user) return false;
  await verif.auth.signOut().catch(() => undefined);
  return true;
}

/** Récupère l'invitation et vérifie qu'elle est exploitable (existe, non utilisée, non expirée). */
async function chargerInvitation(token: string) {
  const db = admin();
  const { data: inv } = await db
    .from('invitations')
    .select('token, dossier_id, email, expires_at, used_at')
    .eq('token', token)
    .maybeSingle();
  if (!inv) return { erreur: 'Ce lien est invalide.' as const };
  if (inv.used_at) return { erreur: 'Ce lien a déjà été utilisé.' as const };
  if (new Date(inv.expires_at as string).getTime() < Date.now()) return { erreur: 'Ce lien a expiré.' as const };
  return { inv };
}

export async function GET(req: Request) {
  if (!SUPA_URL || !SERVICE) return NextResponse.json({ error: 'Backend non configuré.' }, { status: 500 });
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!token) return NextResponse.json({ valide: false, error: 'Lien incomplet.' }, { status: 400 });
  const { inv, erreur } = await chargerInvitation(token);
  if (erreur) return NextResponse.json({ valide: false, error: erreur });
  const { data: dossier } = await admin().from('dossiers').select('nom').eq('id', inv!.dossier_id).maybeSingle();
  return NextResponse.json({ valide: true, dossierNom: dossier?.nom ?? 'votre dossier', email: inv!.email ?? '' });
}

export async function POST(req: Request) {
  if (!SUPA_URL || !SERVICE) return NextResponse.json({ error: 'Backend non configuré.' }, { status: 500 });

  let body: { token?: string; email?: string; motDePasse?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 });
  }
  const token = body.token?.trim();
  const email = body.email?.trim().toLowerCase();
  const motDePasse = body.motDePasse ?? '';
  if (!token || !email || !motDePasse) {
    return NextResponse.json({ error: 'Email et mot de passe requis.' }, { status: 400 });
  }

  const { inv, erreur } = await chargerInvitation(token);
  if (erreur) return NextResponse.json({ error: erreur }, { status: 400 });
  // Invitation nominative : seul l'email invité peut l'utiliser.
  const emailInvite = String(inv!.email ?? '').trim().toLowerCase();
  if (emailInvite && email !== emailInvite) {
    return NextResponse.json({ error: 'Ce lien est réservé à une autre adresse email.' }, { status: 403 });
  }
  const db = admin();

  // Compte existant : on ne touche JAMAIS à son mot de passe. On le rattache seulement si la
  // personne prouve qu'elle en est propriétaire (son mot de passe habituel).
  let clientId: string | undefined;
  try {
    clientId = await trouverUtilisateurParEmail(db, email);
  } catch {
    return NextResponse.json({ error: 'Vérification du compte impossible. Réessayez.' }, { status: 502 });
  }
  if (clientId) {
    if (!(await motDePasseValide(email, motDePasse))) {
      return NextResponse.json(
        {
          compteExistant: true,
          error:
            'Un compte existe déjà avec cet email. Saisissez le mot de passe habituel de ce compte (ce lien ne le modifie pas), ou connectez-vous directement.',
        },
        { status: 409 },
      );
    }
  } else {
    if (motDePasse.length < 8) {
      return NextResponse.json({ error: 'Choisissez un mot de passe d’au moins 8 caractères.' }, { status: 400 });
    }
    const { data: created, error: createErr } = await db.auth.admin.createUser({
      email,
      password: motDePasse,
      email_confirm: true,
    });
    if (createErr || !created?.user) {
      return NextResponse.json({ error: createErr?.message ?? 'Création du compte impossible.' }, { status: 400 });
    }
    clientId = created.user.id;
  }

  // Consommer le lien (une seule fois, même en cas de double envoi simultané).
  const { data: pris } = await db
    .from('invitations')
    .update({ used_at: new Date().toISOString() })
    .eq('token', token)
    .is('used_at', null)
    .select('token');
  if (!pris || pris.length === 0) return NextResponse.json({ error: 'Ce lien a déjà été utilisé.' }, { status: 400 });

  // Rattacher au dossier en tant que client, sans jamais modifier un rôle existant (un DAF reste DAF).
  const { error: memErr } = await db
    .from('dossier_membres')
    .upsert(
      { dossier_id: inv!.dossier_id, user_id: clientId, role: 'client' },
      { onConflict: 'dossier_id,user_id', ignoreDuplicates: true },
    );
  if (memErr) {
    // Le lien reste utilisable si le rattachement a échoué.
    await db.from('invitations').update({ used_at: null }).eq('token', token);
    return NextResponse.json({ error: memErr.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
