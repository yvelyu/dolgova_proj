#include "arm3.h"

#include <float.h>
#include <math.h>
#include <stddef.h>

static const double pi = 3.14159265358979323846;

ArmStatus arm_inverse(Arm arm, Point target, Angles *out)
{
    const double l2 = arm.l2, l3 = arm.l3;
    if (out == NULL || !isfinite(arm.l1) || arm.l1 < 0.0 ||
        !isfinite(l2) || !isfinite(l3) || l2 <= 0.0 || l3 <= 0.0 ||
        !isfinite(target.x) || !isfinite(target.y) || !isfinite(target.z)) {
        return ARM_INVALID;
    }

    /* Два прямоугольных треугольника. hypot(a, b) = sqrt(a*a + b*b). */
    const double r = hypot(target.x, target.y);
    const double h = target.z - arm.l1;
    const double d = hypot(r, h);
    const double inner = fabs(l2 - l3);
    const double outer = l2 + l3;
    const double tol = 16.0 * DBL_EPSILON * outer;
    if (!isfinite(outer)) {
        return ARM_INVALID;
    }
    if (!isfinite(d) || d > outer + tol || d < inner - tol) {
        return ARM_UNREACHABLE;
    }

    /* На оси Z азимут произволен. В точке плеча складываем равные звенья. */
    const double q1 = r == 0.0 ? 0.0 : atan2(target.y, target.x);
    if (d == 0.0) {
        if (l2 != l3) {
            return ARM_UNREACHABLE;
        }
        *out = (Angles){0.0, 0.0, 180.0};
        return ARM_OK;
    }

    /* d^2 = (L2 + L3 cos(q3))^2 + (L3 sin(q3))^2.
       Делим длины на одну величину до возведения в квадрат. */
    const double scale = fmax(l2, l3);
    const double a = l2 / scale, b = l3 / scale, t = d / scale;
    if (a == 0.0 || b == 0.0) {
        return ARM_INVALID;
    }
    double c3 = (t*t - a*a - b*b) / (2.0 * a * b);
    if (d >= outer) c3 = 1.0;
    if (d <= inner) c3 = -1.0;
    c3 = fmax(-1.0, fmin(1.0, c3));
    const double q3 = acos(c3);
    const double alpha = atan2(h, r);
    const double beta = atan2(b * sin(q3), a + b * c3);
    const double q2 = alpha - beta;
    const double degrees = 180.0 / pi;
    *out = (Angles){q1 * degrees, q2 * degrees, q3 * degrees};
    return ARM_OK;
}

Point arm_forward(Arm arm, Angles angles)
{
    const double q1 = angles.base * (pi / 180.0);
    const double q2 = angles.shoulder * (pi / 180.0);
    const double q23 = q2 + angles.elbow * (pi / 180.0);
    const double r = arm.l2 * cos(q2) + arm.l3 * cos(q23);
    return (Point){
        r * cos(q1),
        r * sin(q1),
        arm.l1 + arm.l2 * sin(q2) + arm.l3 * sin(q23)
    };
}
