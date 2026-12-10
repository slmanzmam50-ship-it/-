import React from 'react';
import TreasurySafeView, { type TreasurySafeProps } from './TreasurySafeView';

const BusSafeView: React.FC<Omit<TreasurySafeProps, 'variant'>> = (props) => (
    <TreasurySafeView {...props} variant="bus" />
);

export default BusSafeView;
