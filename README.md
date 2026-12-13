# NetFuse website (flat version, no folders)

All files sit in one level, so GitHub and Netlify load the CSS and JavaScript correctly.

Upload every file in this set to the ROOT of your GitHub repository (replace old versions):
index.html about.html services.html downloads.html contact.html terms.html admin.html 404.html
styles.css core.js admin.js config.js netfuse-logo.png netfuse-logo.webp favicon.svg og-image.png netlify.toml

- config.js: keep YOUR version with your Supabase URL and anon key (do not overwrite it with the placeholder one).
- The database does not change. Do NOT re-run supabase-setup.sql.
- After replacing files, delete the old css, js, assets and tools folders from the repository.
- Netlify redeploys automatically after you commit.
