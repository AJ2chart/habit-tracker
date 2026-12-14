import { CategoriesCard } from '@/components/settings/categories-card';
import { Screen } from '@/components/ui';
import { addCategory, archiveCategory, updateCategory } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';

/** Réglages › Catégories : couleurs des blocs du planning. */
export default function CategoriesScreen() {
  const { db, data, reload } = useAppData();
  return (
    <Screen title="Catégories" back="/reglages">
      {data ? (
        <CategoriesCard
          categories={data.categories}
          onSave={(id, name, color) => void updateCategory(db, id, name, color).then(reload)}
          onAdd={(name, color) => void addCategory(db, name, color).then(reload)}
          onArchive={(id) => void archiveCategory(db, id).then(reload)}
        />
      ) : null}
    </Screen>
  );
}
