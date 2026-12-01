/*
 * Средний темп продвижения за всё время.
 *
 * Темп периода — net / days (км² в сутки). Средний темп — накопленный net,
 * делённый на накопленные дни с первого среза; поэтому фильтр «последние
 * N месяцев» не обрезает историю, а только выбирает точки для показа.
 * Работает и в браузере (window.StatsSeries), и в Node (module.exports).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.StatsSeries = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /**
     * Значения средней линии на видимые точки.
     * allPeriods — полный ряд месяцев (для накопления),
     * visiblePeriods — отфильтрованный ряд месяцев,
     * yearly — вернуть по одному значению на год (последний видимый месяц года).
     */
    function averageRateSeries(allPeriods, visiblePeriods, yearly) {
        var all = Array.isArray(allPeriods) ? allPeriods : [];
        var visible = Array.isArray(visiblePeriods) ? visiblePeriods : [];
        var cumulative = {};
        var net = 0;
        var days = 0;

        for (var i = 0; i < all.length; i++) {
            var item = all[i] || {};
            net += Number(item.net) || 0;
            days += Number(item.days) || 0;
            var month = String(item.month || '');
            if (month) cumulative[month] = days > 0 ? net / days : 0;
        }

        if (!yearly) {
            return visible.map(function (period) {
                var key = String((period && period.month) || '');
                return typeof cumulative[key] === 'number' ? cumulative[key] : 0;
            });
        }

        var order = [];
        var lastMonth = {};
        for (var j = 0; j < visible.length; j++) {
            var visibleMonth = String((visible[j] && visible[j].month) || '');
            if (!visibleMonth) continue;
            var year = visibleMonth.slice(0, 4);
            if (!(year in lastMonth)) order.push(year);
            lastMonth[year] = visibleMonth;
        }
        return order.map(function (year) {
            var value = cumulative[lastMonth[year]];
            return typeof value === 'number' ? value : 0;
        });
    }

    return { averageRateSeries: averageRateSeries };
});
