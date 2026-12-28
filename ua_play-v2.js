(function () {
    'use strict';

    // Список проксі для обходу CORS (перебираються автоматично при помилці)
    var PROXIES = [
        '', // Прямий запит (працює в Android-додатку Lampa без проксі)
        'https://corsproxy.io/?',
        'https://api.allorigins.win/raw?url=',
        'https://api.codetabs.com/v1/proxy?quest='
    ];

    var CONFIG = {
        sources: {
            uakino: {
                title: 'UAkino',
                url: 'https://uakino.me',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            dniprofilm: {
                title: 'DniproFilm',
                url: 'https://dniprofilm.online',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            uaflix: {
                title: 'UAflix',
                url: 'https://uaflix.net',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            eneyida: {
                title: 'Eneyida (Енеїда)',
                url: 'https://eneyida.tv',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            uaserials: {
                title: 'UASerials',
                url: 'https://uaserials.pro',
                searchPath: '/index.php?do=search&subaction=search&story='
            },
            kinoukr: {
                title: 'KinoUkr',
                url: 'https://kinoukr.com',
                searchPath: '/index.php?do=search&subaction=search&story='
            }
        }
    };

    function UAOnlineExtended(object) {
        var network = new Lampa.Reguest();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var files = new Lampa.Explorer(object);
        var filter = new Lampa.Filter(object);

        var results = [];
        var active_source = 'uakino';

        // Універсальний завантажувач HTML із перебором проксі та dataType: 'text'
        function fetchHtml(targetUrl, onSuccess, onError, proxyIndex) {
            proxyIndex = proxyIndex || 0;
            if (proxyIndex >= PROXIES.length) {
                if (onError) onError();
                return;
            }

            var proxy = PROXIES[proxyIndex];
            var finalUrl = proxy ? proxy + encodeURIComponent(targetUrl) : targetUrl;

            network.silent(finalUrl, function (html) {
                if (html && typeof html === 'string' && html.length > 200) {
                    onSuccess(html);
                } else {
                    fetchHtml(targetUrl, onSuccess, onError, proxyIndex + 1);
                }
            }, function () {
                fetchHtml(targetUrl, onSuccess, onError, proxyIndex + 1);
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
            scroll.append(Lampa.Template.get('empty', { title: 'Пошук на ' + src.title + '...', descr: 'Зачекайте, йде з\'єднання' }));

            var query = object.movie.title || object.movie.original_title;
            var targetUrl = src.url + src.searchPath + encodeURIComponent(query);

            fetchHtml(targetUrl, function (html) {
                _this.parseSearchResults(html, src.url, src.title);
            }, function () {
                _this.showError('Не вдалося підключитися до ' + src.title);
            });
        };

        // Універсальний парсер карток для українських DLE-сайтів
        this.parseSearchResults = function (html, baseUrl, sourceTitle) {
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

                if (!href.startsWith('http')) {
                    href = baseUrl + (href.startsWith('/') ? '' : '/') + href;
                }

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
                        voice: 'Українська (' + sourceTitle + ')'
                    });
                }
            });

            this.renderResults();
        };

        this.extractVideo = function (pageUrl, title) {
            var _this = this;
            Lampa.Noty.show('Пошук українського потоку...');

            fetchHtml(pageUrl, function (html) {
                var iframeMatch = html.match(/<iframe[^>]+src=["']([^"']+(?:ashdi|tortuga|booba|eneyida|zetvideo|dniprofilm|player)[^"']+)["']/i);

                if (iframeMatch && iframeMatch[1]) {
                    var playerUrl = iframeMatch[1];
                    if (playerUrl.startsWith('//')) playerUrl = 'https:' + playerUrl;

                    fetchHtml(playerUrl, function (playerHtml) {
                        var m3u8Match = playerHtml.match(/file:\s*["']([^"']+\.m3u8[^"']*)["']/);
                        if (m3u8Match && m3u8Match[1]) {
                            Lampa.Player.play({
                                url: m3u8Match[1],
                                title: title
                            });
                            return;
                        }

                        var playlistMatch = playerHtml.match(/file:\s*(\[[\s\S]*?\])\s*[,}]/);
                        if (playlistMatch && playlistMatch[1]) {
                            try {
                                var playlist = JSON.parse(playlistMatch[1]);
                                _this.openPlaylistModal(playlist, title);
                                return;
                            } catch (e) {}
                        }

                        _this.showError('Потік m3u8 не знайдено у плеєрі');
                    }, function () {
                        _this.showError('Плеєр заблокував запит');
                    });
                } else {
                    _this.showError('Плеєр на сторінці фільму не знайдено');
                }
            }, function () {
                _this.showError('Не вдалося завантажити сторінку релізу');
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
                scroll.append(Lampa.Template.get('empty', { title: 'Нічого не знайдено на ' + CONFIG.sources[active_source].title, descr: 'Спробуйте інше джерело у фільтрі' }));
                return;
            }

            results.forEach(function (item) {
                var card = Lampa.Template.get('online_pre', {
                    title: item.title,
                    quality: 'UA / HD',
                    info: item.voice
                });

                card.on('hover:enter', function () {
                    _this.extractVideo(item.url, item.title);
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

        Lampa.Component.add('ua_online_ext', UAOnlineExtended);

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
                        title: 'UA Онлайн (6 джерел)',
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
