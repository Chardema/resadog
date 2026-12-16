import { UTApi } from "uploadthing/server";

// Client serveur UploadThing, créé à la première utilisation (lit
// UPLOADTHING_TOKEN). Simulé dans les tests.
let utapi: UTApi | null = null;

export function getUploadThingApi() {
  utapi ??= new UTApi();
  return utapi;
}
