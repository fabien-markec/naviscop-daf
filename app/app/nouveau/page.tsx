'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Upload } from 'lucide-react';
import { PageHeader } from '@/components/ui';
import { FormulaireProfil } from '@/components/formulaire-profil';
import { useDossier } from '@/lib/dossier-context';

export default function NouveauDossierPage() {
  const { creerDossierVierge, creerExerciceSuivant } = useDossier();
  const router = useRouter();
  const enCours = useRef(false);
  const [erreur, setErreur] = useState('');

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Nouveau dossier"
        subtitle="Renseignez l’identité du client et son profil fiscal. Vous importerez ou saisirez les données comptables ensuite."
      />

      <div className="rounded-xl border border-navy/10 bg-brand/5 px-4 py-3 text-sm text-slate-700">
        Vous partez d’un fichier comptable ?{' '}
        <Link href="/import" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
          <Upload className="h-3.5 w-3.5" /> Importer un FEC ou une balance
        </Link>{' '}
        (le profil fiscal sera demandé juste après).
      </div>

      <FormulaireProfil
        montrerIdentite
        labelSubmit="Créer le dossier"
        onSubmit={async ({ nom, profil, dateBilan, creerSuivant }) => {
          if (enCours.current) return;
          enCours.current = true;
          setErreur('');
          try {
            // N+1 est créé à partir de l'id renvoyé par la création (et non du dossier actif du moment).
            const id = await creerDossierVierge(nom, profil, dateBilan);
            if (creerSuivant) await creerExerciceSuivant({ dossierId: id, dateBilan, profil, nom, basculer: false });
            router.push('/');
          } catch (e) {
            console.error('Création du dossier échouée', e);
            setErreur('La création du dossier a échoué. Vérifiez votre connexion et réessayez.');
            enCours.current = false;
          }
        }}
      />
      {erreur && <p className="text-sm text-rose-600">{erreur}</p>}
    </div>
  );
}
