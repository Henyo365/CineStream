use crate::types::{ExtractionResult, FilterGroupSchema, FilterOption, PageLink, PageMetadata, SourceFilterSchema};
use crate::url_utils::fold_for_search;
use futures_util::future::join_all;
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::Deserialize;
use std::collections::HashSet;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogQuery {
    pub source: Option<String>,
    pub q: Option<String>,
    pub genre: Option<String>,
    pub theme: Option<String>,
    pub kind: Option<String>,
    pub status: Option<String>,
    pub year: Option<String>,
    pub demografia: Option<String>,
    pub categoria: Option<String>,
    pub letter: Option<String>,
    pub sort: Option<String>,
    pub page: Option<u32>,
}

fn opt(value: &str, label: &str) -> FilterOption {
    FilterOption {
        value: value.to_string(),
        label: label.to_string(),
    }
}

fn year_options(from: u32, to: u32) -> Vec<FilterOption> {
    (to..=from)
        .rev()
        .map(|y| opt(&y.to_string(), &y.to_string()))
        .collect()
}

fn letter_options() -> Vec<FilterOption> {
    ('A'..='Z')
        .map(|c| {
            let s = c.to_string();
            opt(&s, &s)
        })
        .collect()
}

/// Returns the native filter definitions supported by a source (or `"all"` for global search).
/// Hidden vault schema is only returned when explicitly requested (`source == "ext_comic"`).
pub fn get_filter_schema(source: &str) -> SourceFilterSchema {
    match source.trim().to_lowercase().as_str() {
        "jkanime" => SourceFilterSchema {
            source: "jkanime".to_string(),
            supports_query_with_filters: true,
            groups: vec![
                FilterGroupSchema {
                    key: "sort".to_string(),
                    label: "Ordenar".to_string(),
                    options: vec![
                        opt("recent", "Más recientes"),
                        opt("popular", "Popularidad"),
                        opt("az", "Nombre A–Z"),
                    ],
                },
                FilterGroupSchema {
                    key: "genre".to_string(),
                    label: "Género".to_string(),
                    options: vec![
                        opt("accion", "Acción"),
                        opt("aventura", "Aventura"),
                        opt("comedia", "Comedia"),
                        opt("drama", "Drama"),
                        opt("fantasia", "Fantasía"),
                        opt("isekai", "Isekai"),
                        opt("romance", "Romance"),
                        opt("sci-fi", "Sci-Fi"),
                        opt("demonios", "Demonios"),
                        opt("magia", "Magia"),
                        opt("sobrenatural", "Sobrenatural"),
                        opt("misterio", "Misterio"),
                        opt("psicologico", "Psicológico"),
                        opt("thriller", "Thriller"),
                        opt("terror", "Terror"),
                        opt("deportes", "Deportes"),
                        opt("artes-marciales", "Artes Marciales"),
                        opt("mecha", "Mecha"),
                        opt("colegial", "Colegial"),
                        opt("cosas-de-la-vida", "Recuentos de la vida"),
                        opt("historico", "Histórico"),
                        opt("militar", "Militar"),
                        opt("super-poderes", "Super Poderes"),
                        opt("vampiros", "Vampiros"),
                        opt("musica", "Música"),
                        opt("harem", "Harem"),
                        opt("ecchi", "Ecchi"),
                    ],
                },
                FilterGroupSchema {
                    key: "kind".to_string(),
                    label: "Tipo".to_string(),
                    options: vec![
                        opt("animes", "Anime TV"),
                        opt("peliculas", "Películas"),
                        opt("ovas", "OVAs"),
                        opt("especiales", "Especiales"),
                        opt("onas", "ONAs"),
                    ],
                },
                FilterGroupSchema {
                    key: "status".to_string(),
                    label: "Estado".to_string(),
                    options: vec![
                        opt("emision", "En emisión"),
                        opt("finalizados", "Finalizados"),
                        opt("estrenos", "Por estrenar"),
                    ],
                },
                FilterGroupSchema {
                    key: "demografia".to_string(),
                    label: "Demografía".to_string(),
                    options: vec![
                        opt("shounen", "Shounen"),
                        opt("seinen", "Seinen"),
                        opt("shoujo", "Shoujo"),
                        opt("josei", "Josei"),
                        opt("nios", "Niños"),
                    ],
                },
                FilterGroupSchema {
                    key: "categoria".to_string(),
                    label: "Categoría".to_string(),
                    options: vec![opt("latino", "Español Latino"), opt("donghua", "Donghua")],
                },
                FilterGroupSchema {
                    key: "year".to_string(),
                    label: "Año".to_string(),
                    options: year_options(2026, 2012),
                },
                FilterGroupSchema {
                    key: "letter".to_string(),
                    label: "Letra".to_string(),
                    options: letter_options(),
                },
            ],
        },
        "leercapitulo" => SourceFilterSchema {
            source: "leercapitulo".to_string(),
            supports_query_with_filters: true,
            groups: vec![
                FilterGroupSchema {
                    key: "kind".to_string(),
                    label: "Tipo".to_string(),
                    options: vec![
                        opt("manhwa", "Manhwa"),
                        opt("manga", "Manga"),
                        opt("manhua", "Manhua"),
                        opt("comic", "Comic"),
                    ],
                },
                FilterGroupSchema {
                    key: "status".to_string(),
                    label: "Estado".to_string(),
                    options: vec![
                        opt("ongoing", "En emisión"),
                        opt("completed", "Completado"),
                        opt("paused", "Pausado"),
                        opt("cancelled", "Cancelado"),
                    ],
                },
                FilterGroupSchema {
                    key: "genre".to_string(),
                    label: "Género".to_string(),
                    options: vec![
                        opt("action", "Acción"),
                        opt("adventure", "Aventura"),
                        opt("fantasy", "Fantasía"),
                        opt("isekai", "Isekai"),
                        opt("romance", "Romance"),
                        opt("comedy", "Comedia"),
                        opt("drama", "Drama"),
                        opt("sci-fi", "Sci-Fi"),
                        opt("horror", "Horror"),
                        opt("mystery", "Misterio"),
                        opt("psychological", "Psicológico"),
                        opt("thriller", "Thriller"),
                        opt("slice-of-life", "Slice of Life"),
                        opt("sports", "Deportes"),
                        opt("wuxia", "Wuxia"),
                        opt("artes-marciales", "Artes Marciales"),
                        opt("sobrenatural", "Sobrenatural"),
                        opt("shounen", "Shounen"),
                        opt("seinen", "Seinen"),
                        opt("shoujo", "Shoujo"),
                        opt("tragedy", "Tragedia"),
                        opt("historical", "Histórico"),
                        opt("ecchi", "Ecchi"),
                    ],
                },
                FilterGroupSchema {
                    key: "theme".to_string(),
                    label: "Temática".to_string(),
                    options: vec![
                        opt("martial-arts", "Artes Marciales"),
                        opt("reincarnation", "Reencarnación"),
                        opt("magic", "Magia"),
                        opt("school-life", "Vida Escolar"),
                        opt("monsters", "Monstruos"),
                        opt("demons", "Demonios"),
                        opt("survival", "Supervivencia"),
                        opt("video-games", "Videojuegos"),
                        opt("virtual-reality", "Realidad Virtual"),
                        opt("time-travel", "Viaje en el Tiempo"),
                        opt("villainess", "Villana"),
                        opt("vampires", "Vampiros"),
                        opt("harem", "Harem"),
                        opt("post-apocalyptic", "Post-Apocalíptico"),
                    ],
                },
                FilterGroupSchema {
                    key: "sort".to_string(),
                    label: "Ordenar".to_string(),
                    options: vec![opt("az", "A–Z"), opt("za", "Z–A")],
                },
            ],
        },
        "hackstore" => SourceFilterSchema {
            source: "hackstore".to_string(),
            supports_query_with_filters: true,
            groups: vec![
                FilterGroupSchema {
                    key: "kind".to_string(),
                    label: "Categoría".to_string(),
                    options: vec![
                        opt("peliculas", "Películas"),
                        opt("series", "Series"),
                        opt("animes", "Animes"),
                        opt("estrenos", "Próximos estrenos"),
                    ],
                },
                FilterGroupSchema {
                    key: "genre".to_string(),
                    label: "Género".to_string(),
                    options: vec![
                        opt("accion", "Acción"),
                        opt("aventura", "Aventura"),
                        opt("comedia", "Comedia"),
                        opt("drama", "Drama"),
                        opt("terror", "Terror"),
                        opt("ciencia-ficcion", "Ciencia Ficción"),
                        opt("fantasia", "Fantasía"),
                        opt("animacion", "Animación"),
                        opt("suspenso", "Suspenso"),
                        opt("crimen", "Crimen"),
                        opt("romance", "Romance"),
                        opt("familia", "Familia"),
                        opt("misterio", "Misterio"),
                        opt("belica", "Bélica"),
                    ],
                },
                FilterGroupSchema {
                    key: "year".to_string(),
                    label: "Año".to_string(),
                    options: year_options(2026, 2010),
                },
                FilterGroupSchema {
                    key: "sort".to_string(),
                    label: "Ordenar".to_string(),
                    options: vec![
                        opt("recent", "Más recientes"),
                        opt("az", "A–Z"),
                        opt("za", "Z–A"),
                    ],
                },
            ],
        },
        "animeflv" => SourceFilterSchema {
            source: "animeflv".to_string(),
            supports_query_with_filters: true,
            groups: vec![
                FilterGroupSchema {
                    key: "kind".to_string(),
                    label: "Sección".to_string(),
                    options: vec![
                        opt("ultimos", "Últimos episodios"),
                        opt("directorio", "Directorio de animes"),
                    ],
                },
                FilterGroupSchema {
                    key: "sort".to_string(),
                    label: "Ordenar".to_string(),
                    options: vec![
                        opt("recent", "Más recientes"),
                        opt("az", "A–Z"),
                        opt("za", "Z–A"),
                    ],
                },
                FilterGroupSchema {
                    key: "letter".to_string(),
                    label: "Letra".to_string(),
                    options: letter_options(),
                },
            ],
        },
        "ext_comic" => {
            // Runtime-constructed options using existing obfuscated keys
            let dec = |bytes: &[u8]| -> String { bytes.iter().map(|b| (b ^ 0x5A) as char).collect() };
            SourceFilterSchema {
                source: "ext_comic".to_string(),
                supports_query_with_filters: true,
                groups: vec![
                    FilterGroupSchema {
                        key: "kind".to_string(),
                        label: "Formato".to_string(),
                        options: vec![
                            opt(&dec(&[62, 53, 47, 48, 51, 52, 41, 50, 51]), "Especiales"),
                            opt("manga", "Manga"),
                            opt("manhwa", "Manhwa"),
                            opt("comic", "Comics"),
                        ],
                    },
                    FilterGroupSchema {
                        key: "categoria".to_string(),
                        label: "Estilo".to_string(),
                        options: vec![
                            opt(&dec(&[47, 52, 57, 63, 52, 41, 53, 40, 63, 62]), "Sin filtro"),
                            opt(&dec(&[44, 59, 52, 51, 54, 54, 59]), "Romántico"),
                            opt(&dec(&[35, 47, 40, 51]), "GL"),
                            opt(&dec(&[35, 59, 53, 51]), "BL"),
                        ],
                    },
                    FilterGroupSchema {
                        key: "sort".to_string(),
                        label: "Ordenar".to_string(),
                        options: vec![
                            opt("recent", "Recientes"),
                            opt("az", "A–Z"),
                            opt("za", "Z–A"),
                        ],
                    },
                ],
            }
        }
        _ => SourceFilterSchema {
            source: "all".to_string(),
            supports_query_with_filters: true,
            groups: vec![
                FilterGroupSchema {
                    key: "kind".to_string(),
                    label: "Formato".to_string(),
                    options: vec![
                        opt("anime", "Anime"),
                        opt("peliculas", "Películas"),
                        opt("series", "Series"),
                        opt("manga", "Manga / Manhwa"),
                    ],
                },
                FilterGroupSchema {
                    key: "genre".to_string(),
                    label: "Género".to_string(),
                    options: vec![
                        opt("accion", "Acción"),
                        opt("aventura", "Aventura"),
                        opt("comedia", "Comedia"),
                        opt("drama", "Drama"),
                        opt("fantasia", "Fantasía"),
                        opt("isekai", "Isekai"),
                        opt("romance", "Romance"),
                        opt("ciencia-ficcion", "Ciencia Ficción"),
                        opt("terror", "Terror"),
                        opt("misterio", "Misterio"),
                        opt("sobrenatural", "Sobrenatural"),
                        opt("deportes", "Deportes"),
                    ],
                },
                FilterGroupSchema {
                    key: "status".to_string(),
                    label: "Estado".to_string(),
                    options: vec![
                        opt("emision", "En emisión"),
                        opt("finalizados", "Finalizados"),
                    ],
                },
                FilterGroupSchema {
                    key: "year".to_string(),
                    label: "Año".to_string(),
                    options: year_options(2026, 2015),
                },
                FilterGroupSchema {
                    key: "sort".to_string(),
                    label: "Ordenar".to_string(),
                    options: vec![
                        opt("relevance", "Relevancia"),
                        opt("popular", "Popularidad"),
                        opt("az", "A–Z"),
                        opt("za", "Z–A"),
                    ],
                },
            ],
        },
    }
}

fn clean_opt(v: &Option<String>) -> Option<&str> {
    v.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

fn map_genre_for_jkanime(g: &str) -> &str {
    match g.to_lowercase().as_str() {
        "action" | "accion" => "accion",
        "adventure" | "aventura" => "aventura",
        "comedy" | "comedia" => "comedia",
        "fantasy" | "fantasia" => "fantasia",
        "ciencia-ficcion" | "sci-fi" => "sci-fi",
        "horror" | "terror" => "terror",
        "mystery" | "misterio" => "misterio",
        "sports" | "deportes" => "deportes",
        "supernatural" | "sobrenatural" => "sobrenatural",
        "slice-of-life" | "cosas-de-la-vida" => "cosas-de-la-vida",
        "psychological" | "psicologico" => "psicologico",
        "historical" | "historico" => "historico",
        _ => g,
    }
}

fn map_genre_for_leercapitulo(g: &str) -> &str {
    match g.to_lowercase().as_str() {
        "accion" | "action" => "action",
        "aventura" | "adventure" => "adventure",
        "comedia" | "comedy" => "comedy",
        "fantasia" | "fantasy" => "fantasy",
        "ciencia-ficcion" | "sci-fi" => "sci-fi",
        "terror" | "horror" => "horror",
        "misterio" | "mystery" => "mystery",
        "deportes" | "sports" => "sports",
        "sobrenatural" | "supernatural" => "sobrenatural",
        "psicologico" | "psychological" => "psychological",
        "historico" | "historical" => "historical",
        "cosas-de-la-vida" | "slice-of-life" => "slice-of-life",
        _ => g,
    }
}

fn map_genre_for_hackstore(g: &str) -> &str {
    match g.to_lowercase().as_str() {
        "action" | "accion" => "accion",
        "adventure" | "aventura" => "aventura",
        "comedy" | "comedia" => "comedia",
        "fantasy" | "fantasia" => "fantasia",
        "sci-fi" | "ciencia-ficcion" => "ciencia-ficcion",
        "horror" | "terror" => "terror",
        "mystery" | "misterio" => "misterio",
        "thriller" | "suspenso" => "suspenso",
        _ => g,
    }
}

/// Builds the exact native target URL for a source given structured filters.
pub fn build_native_browse_url(source: &str, params: &CatalogQuery) -> Option<String> {
    let q = clean_opt(&params.q);
    let genre = clean_opt(&params.genre);
    let theme = clean_opt(&params.theme);
    let kind = clean_opt(&params.kind);
    let status = clean_opt(&params.status);
    let year = clean_opt(&params.year);
    let demografia = clean_opt(&params.demografia);
    let categoria = clean_opt(&params.categoria);
    let letter = clean_opt(&params.letter);
    let sort = clean_opt(&params.sort);
    let page = params.page.filter(|&p| p > 1);

    match source.trim().to_lowercase().as_str() {
        "jkanime" => {
            let has_dir_filters = genre.is_some()
                || kind.is_some()
                || status.is_some()
                || year.is_some()
                || demografia.is_some()
                || categoria.is_some()
                || letter.is_some()
                || matches!(sort, Some("popular") | Some("az"));

            if let Some(q_str) = q {
                if !has_dir_filters {
                    let enc = utf8_percent_encode(q_str, NON_ALPHANUMERIC).to_string();
                    return Some(match page {
                        Some(p) => format!("https://jkanime.net/buscar/{enc}/{p}/"),
                        None => format!("https://jkanime.net/buscar/{enc}/"),
                    });
                }
            }

            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            if let Some(s) = sort {
                match s {
                    "popular" => {
                        ser.append_pair("filtro", "popularidad");
                    }
                    "az" => {
                        ser.append_pair("filtro", "nombre");
                    }
                    _ => {}
                }
            }
            if let Some(g) = genre {
                ser.append_pair("genero", map_genre_for_jkanime(g));
            }
            if let Some(k) = kind {
                let mapped = match k {
                    "anime" | "animes" => "animes",
                    "pelicula" | "peliculas" => "peliculas",
                    "ova" | "ovas" => "ovas",
                    "especial" | "especiales" => "especiales",
                    "ona" | "onas" => "onas",
                    other => other,
                };
                ser.append_pair("tipo", mapped);
            }
            if let Some(st) = status {
                let mapped = match st {
                    "ongoing" | "emision" => "emision",
                    "completed" | "finalizados" => "finalizados",
                    "upcoming" | "estrenos" => "estrenos",
                    other => other,
                };
                ser.append_pair("estado", mapped);
            }
            if let Some(d) = demografia {
                ser.append_pair("demografia", d);
            }
            if let Some(c) = categoria {
                ser.append_pair("categoria", c);
            }
            if let Some(y) = year {
                ser.append_pair("fecha", y);
            }
            if let Some(l) = letter {
                ser.append_pair("letra", &l.to_uppercase());
            }
            if let Some(p) = page {
                ser.append_pair("p", &p.to_string());
            }
            let qs = ser.finish();
            if qs.is_empty() {
                Some("https://jkanime.net/directorio".to_string())
            } else {
                Some(format!("https://jkanime.net/directorio?{qs}"))
            }
        }
        "leercapitulo" => {
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            if let Some(q_str) = q {
                ser.append_pair("q", q_str);
            }
            if let Some(g) = genre {
                ser.append_pair("genre", map_genre_for_leercapitulo(g));
            }
            if let Some(t) = theme {
                ser.append_pair("theme", t);
            }
            if let Some(k) = kind {
                let mapped = match k {
                    "manhwa" => "manhwa",
                    "manhua" => "manhua",
                    "comic" => "comic",
                    _ => "manga",
                };
                ser.append_pair("type", mapped);
            }
            if let Some(st) = status {
                let mapped = match st {
                    "emision" | "ongoing" => "ongoing",
                    "finalizados" | "completed" => "completed",
                    "paused" => "paused",
                    "cancelled" => "cancelled",
                    other => other,
                };
                ser.append_pair("status", mapped);
            }
            if let Some(s) = sort {
                if matches!(s, "az" | "za") {
                    ser.append_pair("sort", s);
                }
            }
            if let Some(p) = page {
                ser.append_pair("page", &p.to_string());
            }
            let qs = ser.finish();
            if qs.is_empty() {
                Some("https://www.leercapitulo.co/manga/".to_string())
            } else {
                Some(format!("https://www.leercapitulo.co/manga/?{qs}"))
            }
        }
        "hackstore" => {
            if let Some(q_str) = q {
                let enc = utf8_percent_encode(q_str, NON_ALPHANUMERIC).to_string();
                return Some(match page {
                    Some(p) => format!("https://hackstore.is/page/{p}/?s={enc}"),
                    None => format!("https://hackstore.is/?s={enc}"),
                });
            }
            let base_path = if let Some(g) = genre {
                format!("https://hackstore.is/genero/{}/", map_genre_for_hackstore(g))
            } else if let Some(y) = year {
                format!("https://hackstore.is/year/{y}/")
            } else {
                match kind {
                    Some("series") => "https://hackstore.is/series/".to_string(),
                    Some("animes") | Some("anime") => "https://hackstore.is/animes/".to_string(),
                    Some("estrenos") => {
                        "https://hackstore.is/proximos-estrenos-peliculas/".to_string()
                    }
                    _ => "https://hackstore.is/peliculas/".to_string(),
                }
            };
            Some(match page {
                Some(p) => format!("{base_path}page/{p}/"),
                None => base_path,
            })
        }
        "animeflv" => {
            if let Some(q_str) = q {
                let enc = utf8_percent_encode(q_str, NON_ALPHANUMERIC).to_string();
                return Some(match page {
                    Some(p) => format!("https://animeflv.or.at/page/{p}/?s={enc}"),
                    None => format!("https://animeflv.or.at/?s={enc}"),
                });
            }
            if matches!(kind, Some("ultimos")) {
                return Some(match page {
                    Some(p) => format!("https://animeflv.or.at/?episodes_page={p}"),
                    None => "https://animeflv.or.at/".to_string(),
                });
            }
            Some(match page {
                Some(p) => format!("https://animeflv.or.at/anime/page/{p}/"),
                None => "https://animeflv.or.at/anime/".to_string(),
            })
        }
        "ext_comic" => {
            let dom = crate::adapters::ext_comic::vault_domain();
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            if let Some(q_str) = q {
                ser.append_pair("title", q_str);
            }
            if let Some(k) = kind {
                if k == "comic" {
                    return Some(format!("https://{dom}/comics"));
                }
                ser.append_pair("type", k);
            }
            if let Some(cat) = categoria {
                if cat.len() <= 5 {
                    ser.append_pair("tag", cat);
                } else {
                    ser.append_pair("content", cat);
                }
            }
            if let Some(p) = page {
                ser.append_pair("page", &p.to_string());
            }
            let qs = ser.finish();
            if qs.is_empty() {
                Some(format!("https://{dom}/biblioteca"))
            } else {
                Some(format!("https://{dom}/biblioteca?{qs}"))
            }
        }
        _ => None,
    }
}

fn post_filter_and_sort(pages: &mut Vec<PageLink>, params: &CatalogQuery, query_applied_natively: bool) {
    // 1. Secondary query filter when source URL used directory filters instead of text search
    if let Some(q) = clean_opt(&params.q) {
        if !query_applied_natively {
            let q_fold = fold_for_search(q);
            let tokens: Vec<&str> = q_fold.split_whitespace().collect();
            pages.retain(|p| {
                let t_fold = fold_for_search(&p.title);
                let s_fold = p.subtitle.as_deref().map(fold_for_search).unwrap_or_default();
                tokens
                    .iter()
                    .all(|tok| t_fold.contains(*tok) || s_fold.contains(*tok))
            });
        }
    }

    // 2. Letter filter (helpful for AnimeFLV, Hackstore, LeerCapitulo, and global results)
    if let Some(letter) = clean_opt(&params.letter) {
        let target_prefix = fold_for_search(letter);
        if !target_prefix.is_empty() {
            pages.retain(|p| fold_for_search(&p.title).starts_with(&target_prefix));
        }
    }

    // 3. Year filter when combined with another primary filter (e.g. Hackstore genre + year)
    if let Some(year) = clean_opt(&params.year) {
        let has_any_year = pages.iter().any(|p| {
            p.year.as_deref() == Some(year)
                || p.title.contains(year)
                || p.url.contains(year)
                || p.subtitle.as_deref().map(|s| s.contains(year)).unwrap_or(false)
        });
        if has_any_year {
            pages.retain(|p| {
                p.year.as_deref() == Some(year)
                    || p.title.contains(year)
                    || p.url.contains(year)
                    || p.subtitle.as_deref().map(|s| s.contains(year)).unwrap_or(false)
            });
        }
    }

    // 4. Secondary sort
    if let Some(sort) = clean_opt(&params.sort) {
        match sort {
            "az" => pages.sort_by(|a, b| fold_for_search(&a.title).cmp(&fold_for_search(&b.title))),
            "za" => pages.sort_by(|a, b| fold_for_search(&b.title).cmp(&fold_for_search(&a.title))),
            _ => {}
        }
    }
}

/// Runs a filtered catalog browse or multi-source filtered search completely in Rust.
pub async fn run_filtered_browse<F, Fut>(
    params: &CatalogQuery,
    extract_fn: F,
) -> Result<ExtractionResult, String>
where
    F: Fn(String) -> Fut,
    Fut: std::future::Future<Output = Result<ExtractionResult, String>>,
{
    let source = params
        .source
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("all")
        .to_lowercase();

    // Single source filtered browse
    if source != "all" {
        let url = build_native_browse_url(&source, params)
            .ok_or_else(|| format!("Fuente desconocida: {source}"))?;
        let mut res = extract_fn(url.clone()).await?;
        let query_in_url = url.contains("?s=")
            || url.contains("/buscar/")
            || url.contains("q=")
            || url.contains("title=");
        post_filter_and_sort(&mut res.pages, params, query_in_url);

        let mut summary_parts: Vec<String> = Vec::new();
        if let Some(q) = clean_opt(&params.q) {
            summary_parts.push(format!("\"{q}\""));
        }
        if let Some(g) = clean_opt(&params.genre) {
            summary_parts.push(format!("Género: {g}"));
        }
        if let Some(k) = clean_opt(&params.kind) {
            summary_parts.push(format!("Tipo: {k}"));
        }
        if let Some(st) = clean_opt(&params.status) {
            summary_parts.push(format!("Estado: {st}"));
        }
        if let Some(y) = clean_opt(&params.year) {
            summary_parts.push(format!("Año: {y}"));
        }
        if let Some(c) = clean_opt(&params.categoria) {
            summary_parts.push(c.to_string());
        }
        if !summary_parts.is_empty() {
            res.metadata.description = Some(format!(
                "{} resultados • {}",
                res.pages.len(),
                summary_parts.join(" · ")
            ));
        }
        return Ok(res);
    }

    // Multi-source filtered browse/search (`source == "all"`)
    let kind = clean_opt(&params.kind).map(str::to_lowercase);
    let mut selected_sources: Vec<(&'static str, &'static str)> = Vec::new();
    match kind.as_deref() {
        Some("manga") | Some("manhwa") | Some("manhua") | Some("comic") => {
            selected_sources.push(("leercapitulo", "LeerCapitulo"));
        }
        Some("peliculas") | Some("series") | Some("estrenos") => {
            selected_sources.push(("hackstore", "Hackstore"));
            if kind.as_deref() == Some("peliculas") {
                selected_sources.push(("jkanime", "JKAnime"));
            }
        }
        Some("anime") | Some("animes") | Some("ovas") | Some("especiales") | Some("onas") => {
            selected_sources.push(("jkanime", "JKAnime"));
            selected_sources.push(("animeflv", "AnimeFLV"));
            selected_sources.push(("hackstore", "Hackstore"));
        }
        _ => {
            selected_sources.push(("jkanime", "JKAnime"));
            selected_sources.push(("animeflv", "AnimeFLV"));
            selected_sources.push(("hackstore", "Hackstore"));
            selected_sources.push(("leercapitulo", "LeerCapitulo"));
        }
    }

    let mut targets: Vec<(&'static str, String, bool)> = Vec::new();
    for (src_key, src_label) in selected_sources {
        if let Some(u) = build_native_browse_url(src_key, params) {
            let has_q = u.contains("?s=") || u.contains("/buscar/") || u.contains("q=");
            targets.push((src_label, u, has_q));
        }
    }

    let futs = targets.into_iter().map(|(label, url, has_q)| {
        let fut = extract_fn(url);
        async move { (label, has_q, fut.await) }
    });
    let results = join_all(futs).await;

    let q_opt = clean_opt(&params.q);
    let mut combined: Vec<PageLink> = Vec::new();
    let mut seen_urls: HashSet<String> = HashSet::new();

    for (src_label, has_q, res) in results {
        if let Ok(mut data) = res {
            post_filter_and_sort(&mut data.pages, params, has_q);
            for mut p in data.pages {
                if !seen_urls.insert(p.url.clone()) {
                    continue;
                }
                if let Some(q_str) = q_opt {
                    let s = crate::search::score_title(q_str, &p.title);
                    p.score = Some((s * 100.0).round() / 100.0);
                }
                p.source = Some(src_label.to_string());
                p.subtitle = Some(match p.subtitle {
                    Some(sub) if !sub.is_empty() && !sub.starts_with(src_label) => {
                        format!("{src_label} • {sub}")
                    }
                    Some(sub) if !sub.is_empty() => sub,
                    _ => src_label.to_string(),
                });
                combined.push(p);
            }
        }
    }

    match clean_opt(&params.sort) {
        Some("az") => {
            combined.sort_by(|a, b| fold_for_search(&a.title).cmp(&fold_for_search(&b.title)))
        }
        Some("za") => {
            combined.sort_by(|a, b| fold_for_search(&b.title).cmp(&fold_for_search(&a.title)))
        }
        _ if q_opt.is_some() => {
            combined.sort_by(|a, b| {
                let sb = b.score.unwrap_or(0.0);
                let sa = a.score.unwrap_or(0.0);
                sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        _ => {}
    }

    let title = match q_opt {
        Some(q_str) => format!("Resultados para \"{q_str}\""),
        None => "Catálogo filtrado".to_string(),
    };

    Ok(ExtractionResult {
        adapter: "global-search".to_string(),
        metadata: PageMetadata {
            title,
            description: Some(format!("{} resultados combinados con motor Rust", combined.len())),
            site_name: Some("Búsqueda y filtros (Rust)".to_string()),
            favicon: None,
            poster: None,
            backdrop: None,
            info_url: None,
            status: None,
            rating: None,
            year: None,
            duration: None,
            genres: None,
            source_url: "browse://filtered".to_string(),
        },
        videos: Vec::new(),
        images: Vec::new(),
        pdfs: Vec::new(),
        pages: combined,
        related: None,
        next_page_url: None,
    })
}
