import React from 'react';
import TreasurySafeView, { type TreasurySafeProps } from './TreasurySafeView';

const SafeView: React.FC<Omit<TreasurySafeProps, 'variant'>> = (props) => (
    <TreasurySafeView {...props} variant="branch" />
);

export default SafeView;
