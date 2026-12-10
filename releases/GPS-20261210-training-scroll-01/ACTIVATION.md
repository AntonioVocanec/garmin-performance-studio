# Skrolanje u modulu Trening & Load

Aktiviran je frontend a8560a235b796626f1062c6eab2e6628bb1a8456. Oznaka prati Plan → Aktivnosti → Opterećenje → Usporedbe → Trendovi → Oprema, te obrnuti redoslijed. Pri kraju sadržaja mjesto na kojem se određuje aktivna skupina pomiče se prema dnu vidljivog prostora. Vertikalnu gestu preko platna grafa obrađuje glavni scroll element. Vodoravno povlačenje i klizači ostaju dostupni grafu.

Na prethodnom buildu stvarni događaj kotačića nad grafom VO₂ max ostavljao je položaj nepromijenjen na mobilnoj i desktop širini u QA provjeri. Zastoj je ponovljen i vertikalnom gestom u emuliranom mobilnom Chromiumu.

Završni build prošao je typecheck, Vite build, puni Chromium paket (265), ciljane Firefox provjere (11) i zasebni sintetički test dodira u Chromiumu. Test dodira koristi CDP te je preskočen u Firefoxu. Backend regresija (274) je prošla. Produkcijska provjera koristila je izravni pristup na 1366 × 768 i Tailscale na 390 × 844. U oba je prolaza provjeren kotačić nad grafom te svih šest oznaka pri kontinuiranom skrolanju do dna i natrag do vrha. Emulirana uspravna gesta nad produkcijskim grafom provjerena je i preko Tailscalea. Fizički uređaj ostaje otvorena provjera.

Prethodno izdanje je GPS-20261210-app-shell-01. Provjereni prethodni dist, manifest, izvorni kod i SQLite kopija nalaze se pod backups/GPS-20261210-training-scroll-01. Za povrat ovog frontend izdanja provjeriti sadržaj previous-live-dist prema previous-manifest.json te atomski vratiti njegov index.html u dist. Hashirani resursi obje verzije ostaju na disku. Aktivna baza ostaje u uporabi. Potom ponovno provjeriti resurse prethodnog manifesta i /api/health lokalno i preko Tailscalea.
