# Mi biblioteca

App instalable en el iPhone que guarda los libros en tu Google Sheets. Este repositorio solo contiene código: no subas aquí la hoja, los CSV ni la clave.

## 1. Hoja de Google
1. Sube `biblioteca.xlsx` a Google Drive, ábrelo y elige **Archivo > Guardar como hoja de cálculo de Google**.
2. En esa hoja nueva: **Extensiones > Apps Script**. Borra lo que haya, pega `apps-script/Codigo.gs` y guarda.
3. Elige la función `configurar`, pulsa **Ejecutar** y autoriza el acceso. Google avisará de que la app no está verificada: es tu propio script.
4. Copia la clave que aparece en el registro de ejecución.
5. **Implementar > Nueva implementación > Aplicación web**. Ejecutar como: **Yo**. Acceso: **Cualquier usuario**. Copia la dirección que termina en `/exec`.

Cualquiera puede abrir esa dirección, pero sin la clave no devuelve datos. No compartas la clave. Para cambiarla, ejecuta `nuevaClave`.

## 2. GitHub Pages
En el repositorio: **Settings > Pages > Deploy from a branch > main > / (root)**.

## 3. iPhone
1. Abre la web en Safari: **Compartir > Añadir a pantalla de inicio**.
2. Abre la app **desde el icono** y pega la dirección y la clave en **Ajustes**.
3. En **Añadir**, permite la cámara.

Las portadas se buscan por ISBN en Amazon y Open Library. En la ficha de cada libro, **Cambiar portada** permite elegir otra o hacer una foto.

Si ya habías instalado una versión anterior del script, pega de nuevo `Codigo.gs` y publica con **Implementar > Gestionar implementaciones > Editar > Versión nueva**. La dirección y la clave no cambian.

No cambies los nombres de las pestañas ni las columnas de la hoja.

El lector de códigos es [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (licencia MIT, en `vendor/`).

## Revisión y préstamos

Inicio › Revisión de biblioteca. El avance se guarda en la hoja (columna `visto` y pestaña `Revisiones`), así que se puede seguir en otro dispositivo. Necesita la última versión de `apps-script/Codigo.gs`: pegarla y publicar con Gestionar implementaciones › Editar › Versión nueva.

## Cargar correcciones

Ajustes › Cargar correcciones acepta un archivo JSON con series por corregir y libros por añadir. Muestra los cambios antes de aplicarlos. Ese archivo contiene tus datos: no lo subas a este repositorio.
