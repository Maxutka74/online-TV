(function () {
    'use strict';

    // Робочі CORS-проксі та прямий запит для APK
    var PROXIES = [
        '',
        'https://corsproxy.io/?url=',
        'https://api.codetabs.com/v1/proxy?quest=',
        'https://thingproxy.freeboard.io/fetch/'
    ];

    // Джерела: українські балансери по ID (без Cloudflare) + агрегатори/дзеркала
    var CONFIG = {
        sources: {
            ashdi: {
                title: 'Ashdi (UA База по ID)',
                type: 'balancer_ashdi'
            },
            tortuga: {
                title: 'Tortuga (UA Озвучки)',
                type: 'balancer_tortuga'
            },
            rezka_ua: {
                title: 'HDRezka (UA Пошук)',
                type: 'aggregator',
                url: 'https://hdrezka.ag/search/?do=search&subaction=search&q='
            },
            eneyida: {
                title: 'Eneyida (Енеїда)',
                type: 'dle',
                url: 'https://eneyida.tv',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            uakino: {
                title: 'UAkino',
                type: 'dle',
                url: 'https://uakino.club',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            uaserials: {
                title: 'UASerials',
                type: 'dle',
                url: 'https://uaserials.pro',
                searchPath: '/index.php?do=search&subaction=search&story='
            }
        }
    };

    function UAOnlineWorking(object) {
        var network = new Lampa.Reguest();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var files = new Lampa.Explorer(object);
        var filter = new Lampa.Filter(object);

        var results = [];
        var active_source = 'ashdi';

        function fetchUrl(targetUrl, onSuccess, onError, proxyIndex) {
            proxyIndex = proxyIndex || 0;
            if (proxyIndex >= PROXIES.length) {
                if (onError) onError();
                return;
            }

            var proxy = PROXIES[proxyIndex];
            var finalUrl = proxy ? proxy + encodeURIComponent(targetUrl) : targetUrl;

            network.silent(finalUrl, function (data) {
                if (data && typeof data === 'string' && data.length > 50 && data.indexOf('Just a moment...') === -1 && data.indexOf('Attention Required! | Cloudflare') === -1) {
                    onSuccess(data);
                } else {
                    fetchUrl(targetUrl, onSuccess, onError, proxyIndex + 1);
                }
            }, function () {
                fetchUrl(targetUrl, onSuccess, onError, proxyIndex + 1);
            }, false, {
                dataType: 'text'
            });
        }

        this.create = function () {
            var _this = this;

            var sourceItems = Object.keys(CONFIG.sources).map(function (key) {
                return {
                    title: CONFIG.sources[key].title,
                    source: key,
                    selected: key === active_source
                };
            });

            filter.set('filter', [
                {
                    title: 'Джерело',
                    subtitle: CONFIG.sources[active_source].title,
                    items: sourceItems
                }
            ]);

            filter.onSelect = function (type, a, b) {
                if (type === 'filter') {
                    active_source = b.source;
                    filter.chosen('Джерело', [b.title]);
                    _this.search();
                }
            };

            scroll.body().addClass('torrent-list');
            files.appendFiles(scroll.render());
            files.appendHead(filter.render());

            this.search();

            return this.render();
        };

        this.search = function () {
            var _this = this;
            var src = CONFIG.sources[active_source];

            scroll.clear();
            scroll.append(Lampa.Template.get('empty', { title: 'Пошук: ' + src.title + '...', descr: 'Отримуємо українські доріжки' }));

            var movie = object.movie || {};
            var query = movie.title || movie.original_title || '';
            var imdbId = movie.imdb_id || '';
            var tmdbId = movie.id || '';

            if (src.type === 'balancer_ashdi') {
                this.searchAshdi(imdbId, tmdbId, query);
            } else if (src.type === 'balancer_tortuga') {
                this.searchTortuga(imdbId, query);
            } else if (src.type === 'aggregator') {
                this.searchRezka(query);
            } else {
                this.searchDLE(src, query);
            }
        };

        // 1. Пошук по базі Ashdi через IMDb ID / TMDB ID / Назву (без Cloudflare)
        this.searchAshdi = function (imdbId, tmdbId, query) {
            var _this = this;
            var searchUrls = [];

            if (imdbId) {
                searchUrls.push('https://api.bhcesh.me/franchise/details?token=eedefb541aeba871d7756d74ac8c4013&imdb_id=' + encodeURIComponent(imdbId));
            }
            if (tmdbId) {
                searchUrls.push('https://api.bhcesh.me/franchise/details?token=eedefb541aeba871d7756d74ac8c4013&tmdb_id=' + encodeURIComponent(tmdbId));
            }
            if (query) {
                searchUrls.push('https://api.bhcesh.me/list?token=eedefb541aeba871d7756d74ac8c4013&name=' + encodeURIComponent(query));
            }

            function tryNext(idx) {
                if (idx >= searchUrls.length) {
                    _this.showError('Фільм не знайдено в базі Ashdi. Спробуйте інше джерело у фільтрі.');
                    return;
                }

                fetchUrl(searchUrls[idx], function (resp) {
                    try {
                        var json = JSON.parse(resp);
                        var list = [];
                        if (json.results && Array.isArray(json.results)) list = json.results;
                        else if (json.iframe_url) list = [json];

                        if (list.length > 0) {
                            results = list.map(function (item) {
                                return {
                                    title: item.name || item.orig_name || query,
                                    url: item.iframe_url,
                                    voice: 'Українська (Ashdi • ' + (item.year || 'HD') + ')',
                                    directIframe: true
                                };
                            });
                            _this.renderResults();
                        } else {
                            tryNext(idx + 1);
                        }
                    } catch (e) {
                        tryNext(idx + 1);
                    }
                }, function () {
                    tryNext(idx + 1);
                });
            }

            tryNext(0);
        };

        // 2. Пошук по Tortuga / Kinobase UA через IMDb ID
        this.searchTortuga = function (imdbId, query) {
            var _this = this;
            if (!imdbId) {
                this.showError('Для цього релізу відсутній IMDb ID');
                return;
            }

            var url = 'https://tortuga.wtf/vod/' + encodeURIComponent(imdbId);
            fetchUrl(url, function (html) {
                if (html.indexOf('.m3u8') !== -1 || html.indexOf('Playerjs') !== -1) {
                    results = [{
                        title: query + ' (Українська озвучка)',
                        url: url,
                        voice: 'Tortuga UA Player',
                        directIframe: true
                    }];
                    _this.renderResults();
                } else {
                    _this.showError('Реліз відсутній на Tortuga');
                }
            }, function () {
                _this.showError('Tortuga тимчасово недоступний');
            });
        };

        // 3. Пошук по HDRezka (містить багато українських дубляжів)
        this.searchRezka = function (query) {
            var _this = this;
            var url = CONFIG.sources.rezka_ua.url + encodeURIComponent(query);

            fetchUrl(url, function (html) {
                var parser = new DOMParser();
                var doc = parser.parseFromString(html, 'text/html');
                var items = doc.querySelectorAll('.b-content__inline_item');

                results = [];
                items.forEach(function (item) {
                    var linkEl = item.querySelector('.b-content__inline_item-link a');
                    var infoEl = item.querySelector('.b-content__inline_item-link div');
                    if (linkEl) {
                        results.push({
                            title: linkEl.textContent.trim(),
                            url: linkEl.getAttribute('href'),
                            voice: 'HDRezka (' + (infoEl ? infoEl.textContent.trim() : 'UA/Orig') + ')',
                            directIframe: false
                        });
                    }
                });

                _this.renderResults();
            }, function () {
                _this.showError('Не вдалося підключитися до HDRezka');
            });
        };

        // 4. Пошук по DLE сайтах (Eneyida, UAkino, UASerials)
        this.searchDLE = function (src, query) {
            var _this = this;
            var targetUrl = src.url + src.searchPath + encodeURIComponent(query);

            fetchUrl(targetUrl, function (html) {
                var parser = new DOMParser();
                var doc = parser.parseFromString(html, 'text/html');
                var cardSelectors = ['.movie-item', '.short-item', '.short', '.sres-wrap', 'article'];
                var titleSelectors = ['.movie-title', '.short-title', '.short_title', '.sres-title', '.th-title', 'h2', 'h3', 'a'];

                var items = [];
                for (var i = 0; i < cardSelectors.length; i++) {
                    var found = doc.querySelectorAll(cardSelectors[i]);
                    if (found.length > 0) {
                        items = found;
                        break;
                    }
                }

                results = [];
                items.forEach(function (item) {
                    var linkEl = item.tagName === 'A' ? item : item.querySelector('a');
                    if (!linkEl) return;

                    var href = linkEl.getAttribute('href');
                    if (!href || href === '#' || href.indexOf('javascript:') === 0) return;
                    if (!href.startsWith('http')) href = src.url + (href.startsWith('/') ? '' : '/') + href;

                    var titleText = '';
                    for (var j = 0; j < titleSelectors.length; j++) {
                        var tEl = item.querySelector(titleSelectors[j]);
                        if (tEl && tEl.textContent.trim().length > 1) {
                            titleText = tEl.textContent.trim();
                            break;
                        }
                    }

                    if (titleText && href) {
                        results.push({
                            title: titleText,
                            url: href,
                            voice: 'Українська (' + src.title + ')',
                            directIframe: false
                        });
                    }
                });

                _this.renderResults();
            }, function () {
                _this.showError('Сайт ' + src.title + ' закритий Cloudflare. Оберіть "Ashdi (UA База по ID)" у фільтрі.');
            });
        };

        this.extractVideo = function (item) {
            var _this = this;
            Lampa.Noty.show('Отримання відеопотоку...');

            if (item.directIframe) {
                this.parsePlayerPage(item.url, item.title);
                return;
            }

            fetchUrl(item.url, function (html) {
                var iframeMatch = html.match(/<iframe[^>]+src=["']([^"']+(?:ashdi|tortuga|booba|eneyida|zetvideo|dniprofilm|voidboost|stream)[^"']+)["']/i);
                if (iframeMatch && iframeMatch[1]) {
                    var playerUrl = iframeMatch[1];
                    if (playerUrl.startsWith('//')) playerUrl = 'https:' + playerUrl;
                    _this.parsePlayerPage(playerUrl, item.title);
                } else {
                    _this.showError('Плеєр на сторінці не знайдено');
                }
            }, function () {
                _this.showError('Не вдалося завантажити сторінку фільму');
            });
        };

        this.parsePlayerPage = function (playerUrl, title) {
            var _this = this;
            fetchUrl(playerUrl, function (playerHtml) {
                // Пошук прямого m3u8
                var m3u8Match = playerHtml.match(/file:\s*["']([^"']+\.m3u8[^"']*)["']/);
                if (m3u8Match && m3u8Match[1]) {
                    Lampa.Player.play({
                        url: m3u8Match[1],
                        title: title
                    });
                    return;
                }

                // Пошук масиву озвучок / серій PlayerJS
                var playlistMatch = playerHtml.match(/file:\s*(\[[\s\S]*?\])\s*[,}]/);
                if (playlistMatch && playlistMatch[1]) {
                    try {
                        var playlist = JSON.parse(playlistMatch[1]);
                        _this.openPlaylistModal(playlist, title);
                        return;
                    } catch (e) {}
                }

                _this.showError('Не вдалося розшифрувати потік плеєра');
            }, function () {
                _this.showError('Плеєр заблокував запит');
            });
        };

        this.openPlaylistModal = function (playlist, baseTitle) {
            var items = [];

            function parseNode(node, prefix) {
                if (node.file && typeof node.file === 'string') {
                    items.push({
                        title: (prefix ? prefix + ' - ' : '') + (node.title || 'Відтворити'),
                        url: node.file
                    });
                } else if (Array.isArray(node.folder)) {
                    node.folder.forEach(function (subNode) {
                        parseNode(subNode, (prefix ? prefix + ' / ' : '') + (node.title || ''));
                    });
                }
            }

            playlist.forEach(function (node) {
                parseNode(node, '');
            });

            if (items.length === 0) {
                this.showError('Плейлист порожній');
                return;
            }

            Lampa.Select.show({
                title: 'Оберіть озвучку / серію',
                items: items,
                onSelect: function (a) {
                    Lampa.Player.play({
                        url: a.url,
                        title: baseTitle + ' (' + a.title + ')'
                    });
                },
                onBack: function () {
                    Lampa.Controller.toggle('content');
                }
            });
        };

        this.renderResults = function () {
            var _this = this;
            scroll.clear();

            if (results.length === 0) {
                scroll.append(Lampa.Template.get('empty', { title: 'Нічого не знайдено', descr: 'Спробуйте інше джерело у кнопці "Фільтр"' }));
                return;
            }

            results.forEach(function (item) {
                var card = Lampa.Template.get('online_pre', {
                    title: item.title,
                    quality: 'UA / HD',
                    info: item.voice
                });

                card.on('hover:enter', function () {
                    _this.extractVideo(item);
                });

                scroll.append(card);
            });
        };

        this.showError = function (msg) {
            scroll.clear();
            scroll.append(Lampa.Template.get('empty', { title: msg, descr: '' }));
        };

        this.start = function () {
            Lampa.Controller.add('content', {
                toggle: function () {
                    Lampa.Controller.collectionSet(scroll.render());
                    Lampa.Controller.collectionFocus(false, scroll.render());
                },
                left: function () {
                    if (Navigator.canmove('left')) Navigator.move('left');
                    else Lampa.Controller.toggle('menu');
                },
                right: function () {
                    Navigator.move('right');
                },
                up: function () {
                    if (Navigator.canmove('up')) Navigator.move('up');
                    else Lampa.Controller.toggle('head');
                },
                down: function () {
                    Navigator.move('down');
                },
                back: function () {
                    Lampa.Activity.backward();
                }
            });

            Lampa.Controller.toggle('content');
        };

        this.pause = function () {};
        this.stop = function () {};

        this.render = function () {
            return files.render();
        };

        this.destroy = function () {
            network.clear();
            files.destroy();
            scroll.destroy();
        };
    }

    function startPlugin() {
        window.ua_online_extended = true;

        Lampa.Component.add('ua_online_ext', UAOnlineWorking);

        Lampa.Listener.follow('full', function (e) {
            if (e.type === 'complite') {
                var uaIcon = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none">' +
                    '<path d="M4 3C4 2.44772 4.44772 2 5 2H19C19.5523 2 20 2.44772 20 3V11H4V3Z" fill="#0057B7"/>' +
                    '<path d="M4 11H20V13.5C20 17.8 16.5 20.8 12 22C7.5 20.8 4 17.8 4 13.5V11Z" fill="#FFD700"/>' +
                    '<path d="M12 4.5V18.5M8.5 7.5V13.5C8.5 14.8 9.8 15.5 12 15.5C14.2 15.5 15.5 14.8 15.5 13.5V7.5M10.2 11.5H13.8" stroke="#1A1A1A" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
                '</svg>';

                var btn = $('<div class="full-start__button selector view--online">' + uaIcon + '<span>UA Онлайн+</span></div>');

                btn.on('hover:enter', function () {
                    Lampa.Activity.push({
                        url: '',
                        title: 'UA Онлайн',
                        component: 'ua_online_ext',
                        movie: e.data.movie,
                        page: 1
                    });
                });

                e.object.activity.render().find('.view--torrent').after(btn);
            }
        });
    }

    if (!window.ua_online_extended) startPlugin();
})();
