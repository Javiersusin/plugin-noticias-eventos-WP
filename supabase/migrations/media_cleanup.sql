-- Limpieza de imágenes del bucket 'entry-media'
-- La app borra los archivos al eliminar una entrada, al reemplazar la portada
-- o al quitar una imagen del cuerpo. Sin esta política el borrado falla (RLS),
-- así que cada usuario solo puede borrar los archivos de su propia carpeta.

create policy "entry_media_delete_owner" on storage.objects
  for delete to authenticated using (
    bucket_id = 'entry-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );