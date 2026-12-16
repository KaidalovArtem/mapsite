/*
 * Чистые серии страницы статистики: средний темп и агрегация по группировкам.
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

    /**
     * Помесячные суммы и итоги по группировкам (directions[].group).
     * order — желаемый порядок групп; незнакомые группы добавляются в конец.
     * yearly: true — метки по годам, значения просуммированы по месяцам года.
     * totals считается за все переданные periods независимо от yearly.
     */
    function groupSeries(directions, periods, order, yearly) {
        var list = Array.isArray(directions) ? directions : [];
        var visible = Array.isArray(periods) ? periods : [];
        var groupOrder = Array.isArray(order) ? order.slice() : [];
        var byId = {};
        var known = {};
        var i;
        var j;

        for (i = 0; i < list.length; i++) {
            var group = list[i].group || 'Без группы';
            byId[list[i].id] = group;
            known[group] = true;
        }
        for (i = 0; i < groupOrder.length; i++) delete known[groupOrder[i]];
        Object.keys(known).forEach(function (name) { groupOrder.push(name); });

        var labels = [];
        var partial = [];
        var bucketOf = {};
        for (i = 0; i < visible.length; i++) {
            var month = String((visible[i] && visible[i].month) || '');
            if (!month) continue;
            var key = yearly ? month.slice(0, 4) : month;
            if (key === '') continue;
            if (!(key in bucketOf)) {
                bucketOf[key] = labels.length;
                labels.push(key);
                partial.push(false);
            }
            if (visible[i].partial) partial[bucketOf[key]] = true;
        }

        var net = {};
        var gain = {};
        var totals = {};
        for (i = 0; i < groupOrder.length; i++) {
            net[groupOrder[i]] = labels.map(function () { return 0; });
            gain[groupOrder[i]] = labels.map(function () { return 0; });
            totals[groupOrder[i]] = { gain: 0, loss: 0, net: 0 };
        }

        for (i = 0; i < list.length; i++) {
            var direction = list[i];
            var groupName = byId[direction.id] || direction.group || 'Без группы';
            var entries = {};
            var directionPeriods = Array.isArray(direction.periods) ? direction.periods : [];
            for (j = 0; j < directionPeriods.length; j++) {
                entries[String(directionPeriods[j].month || '')] = directionPeriods[j];
            }
            for (j = 0; j < visible.length; j++) {
                var visibleMonth = String((visible[j] && visible[j].month) || '');
                if (!visibleMonth) continue;
                var item = entries[visibleMonth];
                if (!item) continue;
                var bucket = yearly ? visibleMonth.slice(0, 4) : visibleMonth;
                var index = bucketOf[bucket];
                if (index == null) continue;
                var addGain = Number(item.gain) || 0;
                var addLoss = Number(item.loss) || 0;
                var addNet = Number(item.net) || 0;
                net[groupName][index] += addNet;
                gain[groupName][index] += addGain;
                totals[groupName].gain += addGain;
                totals[groupName].loss += addLoss;
                totals[groupName].net += addNet;
            }
        }

        return {
            order: groupOrder,
            labels: labels,
            partial: partial,
            net: net,
            gain: gain,
            totals: totals
        };
    }

    /**
     * Симметричная граница шкалы: не меньше 50, кратна 50 и не больше cap.
     * Нужна, чтобы один выброс не сжимал остальные столбики.
     */
    function clipBound(values, cap) {
        var limit = Math.max(50, Number(cap) || 300);
        var maxAbs = 0;
        (Array.isArray(values) ? values : []).forEach(function (value) {
            var number = Math.abs(Number(value));
            if (isFinite(number) && number > maxAbs) maxAbs = number;
        });
        return Math.min(limit, Math.max(50, Math.ceil(maxAbs / 50) * 50));
    }

    /**
     * Строки для подписей у края: подписи одного края, чьи X перекрываются,
     * получают разные строки. Возвращает номер строки для каждого элемента.
     */
    function layoutClippedLabels(items) {
        var list = Array.isArray(items) ? items : [];
        var rows = [];
        list.forEach(function (item, index) {
            var row = 0;
            var taken = true;
            while (taken) {
                taken = false;
                for (var j = 0; j < index; j++) {
                    var other = list[j];
                    if (!other || rows[j] !== row || Boolean(other.positive) !== Boolean(item.positive)) continue;
                    var half = (Number(other.width) || 0) / 2 + (Number(item.width) || 0) / 2 + 2;
                    if (Math.abs((Number(other.x) || 0) - (Number(item.x) || 0)) <= half) {
                        taken = true;
                        row += 1;
                        break;
                    }
                }
            }
            rows.push(row);
        });
        return rows;
    }

    /**
     * Y-координаты подписей значений: подписи, чьи X перекрываются,
     * разводятся по строкам — положительные вверх, отрицательные вниз.
     * Каждый item: { x, width, y, positive }; результат — копии с labelY.
     */
    function layoutBarLabels(items, lineHeight) {
        var gap = Number(lineHeight) > 0 ? Number(lineHeight) : 10;
        var list = Array.isArray(items) ? items : [];
        var placed = [];
        return list.map(function (item) {
            var width = Math.max(0, Number(item.width) || 0);
            var x = Number(item.x) || 0;
            var y = Number(item.y) || 0;
            var step = item.positive ? -gap : gap;
            var guard = 0;
            while (guard < 40 && placed.some(function (other) {
                return Math.abs(other.x - x) < (other.width + width) / 2
                    && Math.abs(other.y - y) < gap;
            })) {
                y += step;
                guard += 1;
            }
            placed.push({ x: x, width: width, y: y });
            var copy = {};
            Object.keys(item).forEach(function (key) { copy[key] = item[key]; });
            copy.labelY = y;
            return copy;
        });
    }

    return {
        averageRateSeries: averageRateSeries,
        groupSeries: groupSeries,
        clipBound: clipBound,
        layoutClippedLabels: layoutClippedLabels,
        layoutBarLabels: layoutBarLabels
    };
});
