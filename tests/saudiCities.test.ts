import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    extractCityFromAddress,
    getAllCityOptions,
    resolveBranchCity,
} from '../src/utils/saudiCities.ts';

describe('saudiCities resolver', () => {
    it('always prioritizes explicit registered branch.city unless empty or أخرى', () => {
        assert.equal(
            resolveBranchCity({
                city: 'الأحساء',
                name: 'مركز الابتكار الذهبي',
                address: 'حي التعاون, Al Hofuf 36361',
                latitude: 25.3834,
                longitude: 49.5899,
            }),
            'الأحساء'
        );

        assert.equal(
            resolveBranchCity({
                city: 'الليث',
                name: 'شركة خدمات القمة',
                address: 'الليث - محطة وقود - ريدان',
                latitude: 20.1556,
                longitude: 40.2879,
            }),
            'الليث'
        );

        assert.equal(
            resolveBranchCity({
                city: 'أخرى',
                name: 'مركز الجبيل3',
                address: 'عبدالصمد الأنصاري, King Fahd Industrial Port, Al Jubail 35526',
                latitude: 27.0027,
                longitude: 49.6247,
            }),
            'الجبيل'
        );
    });

    it('resolves Arabic spelling variations, English Google Maps addresses, and districts', () => {
        assert.equal(extractCityFromAddress('رجال المع - طريق الملك عبدالعزيز - حي الجرف', 'السوائل الذهبية', 18.2716, 42.2470), 'رجال ألمع');
        assert.equal(extractCityFromAddress('عبدالصمد الأنصاري, King Fahd Industrial Port, Al Jubail 35526', 'مركز الجبيل3', 27.0027, 49.6247), 'الجبيل');
        assert.equal(extractCityFromAddress('املج - طريق الملك فيصل - بعد محطة الخليج', 'مركز العاطفي', 25.0470, 37.2640), 'أملج');
        assert.equal(extractCityFromAddress('القريات - طريق الملك فيصل - حي الهجره', 'مركز النور غير', 31.3564, 37.3160), 'القريات');
        assert.equal(extractCityFromAddress('راس تنورة الصناعية', 'مركز جبل العر', 26.7000, 50.0636), 'رأس تنورة');
        assert.equal(extractCityFromAddress('حي الطف سيهات', 'مركز رودكس', 26.4938, 50.0318), 'سيهات');
        assert.equal(extractCityFromAddress('الشارع العام, Al Muhammadiyah, Nairyah 19991', 'مركز عاصفة الحزم', 27.4667, 48.4796), 'النعيرية');
        assert.equal(extractCityFromAddress('حي التعاون, Al Hofuf 36361', 'مركز الابتكار الذهبي', 25.3834, 49.5899), 'الهفوف');
        assert.equal(extractCityFromAddress('الليث - محطة وقود - ريدان', 'شركة خدمات القمة', 20.1556, 40.2879), 'الليث');
        assert.equal(extractCityFromAddress('الجارودية،، شارع مخبز السلطان', 'مركز مهمات السرعة', 26.5359, 49.9925), 'القطيف');
        assert.equal(extractCityFromAddress('سنيات الثقبة', 'مركز هزازالخبر', 26.2501, 50.2012), 'الخبر');
        assert.equal(extractCityFromAddress('الخضرية', 'مركز الخضرية', 26.4404, 50.0559), 'الدمام');
        assert.equal(extractCityFromAddress('حي وادي لبن', 'مركز النهضة ستار', 24.6252, 46.5170), 'الرياض');
    });

    it('falls back to GPS coordinates when address has only street name or DMS coordinates', () => {
        assert.equal(extractCityFromAddress('شارع عثمان بن عفان', 'مركز الشامل رودكس', 26.4247642, 50.0868104), 'الدمام');
        assert.equal(extractCityFromAddress('+طريق الملك عبدالعزيز', 'مركز المنتزة', 25.9202064, 49.6569492), 'بقيق');
        assert.equal(extractCityFromAddress('طريق الملك خالد', 'مركز عجلت الطريق', 28.4367311, 45.9834988), 'حفر الباطن');
        assert.equal(extractCityFromAddress('17°33\'16.8"N 44°18\'06.7"E', 'مركز محمد مسفر', 17.554668, 44.301846), 'نجران');
    });

    it('merges custom branch cities into city options without duplicating or including أخرى', () => {
        const options = getAllCityOptions([
            { city: 'أخرى' },
            { city: 'الرياض' },
            { city: 'طبرجل' },
            { city: '' },
        ]);
        assert.ok(options.includes('طبرجل'));
        assert.ok(!options.includes('أخرى'));
        assert.equal(options.filter((c) => c === 'الرياض').length, 1);
    });
});
